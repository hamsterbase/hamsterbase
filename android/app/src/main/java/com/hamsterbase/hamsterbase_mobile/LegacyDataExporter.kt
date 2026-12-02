package com.hamsterbase.hamsterbase_mobile

import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import android.provider.DocumentsContract
import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import com.getcapacitor.JSObject
import java.io.BufferedOutputStream
import java.io.Closeable
import java.io.File
import java.io.FilterOutputStream
import java.io.IOException
import java.io.OutputStream
import java.nio.file.Files
import java.util.ArrayDeque
import java.util.concurrent.CancellationException
import java.util.concurrent.atomic.AtomicBoolean
import java.util.zip.Deflater
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/** 旧版 --data 目录只在这里访问，桥接调用方不能指定源路径。 */
internal class LegacyDataExporter(context: Context) {
    private val root = File(context.filesDir, "database")
    private val application = context.applicationContext
    private val resolver = context.contentResolver

    companion object {
        private const val BUFFER_SIZE = 64 * 1024
        private const val PROGRESS_INTERVAL_MS = 200L
    }

    private fun stat(file: File) = try {
        Os.lstat(file.path)
    } catch (error: ErrnoException) {
        if (error.errno != OsConstants.ENOENT) throw error
        null
    }

    private fun isDirectory(file: File) = OsConstants.S_ISDIR(stat(file)?.st_mode ?: 0)

    private fun open(file: File, directory: Boolean): ParcelFileDescriptor {
        // O_NONBLOCK 也避免 lstat 和 open 之间文件被换成 FIFO 时阻塞。
        val flags = OsConstants.O_RDONLY or OsConstants.O_NOFOLLOW or OsConstants.O_NONBLOCK
        val fd = Os.open(file.path, flags, 0)
        try {
            val mode = Os.fstat(fd).st_mode
            val expectedType = if (directory) OsConstants.S_ISDIR(mode) else OsConstants.S_ISREG(mode)
            if (!expectedType) throw IOException("Legacy data entry changed type")
            return ParcelFileDescriptor.dup(fd)
        } finally {
            Os.close(fd)
        }
    }

    private class Directory(private val fd: ParcelFileDescriptor, val prefix: String) : Closeable {
        // 固定父目录，即使目录项在遍历期间被替换也不会经由新的符号链接读取。
        val path = File("/proc/self/fd/${fd.fd}")
        private var listing: Closeable? = null
        val names: Iterator<String> by lazy {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                val stream = Files.newDirectoryStream(path.toPath())
                listing = stream
                stream.iterator().asSequence().map { it.fileName.toString() }.iterator()
            } else {
                (path.list() ?: throw IOException("Cannot list legacy data directory")).iterator()
            }
        }

        override fun close() {
            try { listing?.close() } finally { fd.close() }
        }
    }

    /** 统计和写入使用相同的筛选条件。只保留当前目录链，visitFile 可在首次命中时结束遍历。 */
    private fun walk(
        checkCancelled: () -> Unit = {},
        visitDirectory: (String) -> Unit = {},
        visitFile: (File, String, Long) -> Boolean,
    ): Boolean {
        if (!isDirectory(root)) return false
        val stack = ArrayDeque<Directory>()
        val database = Directory(open(root, directory = true), "")
        stack.addLast(database)
        try {
            if (!isDirectory(File(database.path, "workspace")) && !isDirectory(File(database.path, "config"))) {
                return false
            }

            while (stack.isNotEmpty()) {
                checkCancelled()
                val parent = stack.last
                if (!parent.names.hasNext()) {
                    stack.removeLast().close()
                    continue
                }
                val name = parent.names.next()
                if (parent === database && name == "tmpdir") continue
                val file = File(parent.path, name)
                val info = stat(file) ?: continue
                val relative = parent.prefix + name
                when {
                    OsConstants.S_ISDIR(info.st_mode) -> {
                        val directory = Directory(open(file, directory = true), "$relative/")
                        stack.addLast(directory)
                        visitDirectory(directory.prefix)
                    }
                    OsConstants.S_ISREG(info.st_mode) && visitFile(file, relative, info.st_size) -> return true
                }
            }
        } finally {
            while (stack.isNotEmpty()) stack.removeLast().close()
        }
        return false
    }

    fun hasLegacyData(): Boolean = walk { _, _, _ -> true }

    /** 迭代后序删除整个旧版 database 目录（包含 tmpdir 和 cache），绝不跟随符号链接。 */
    fun delete() {
        val rootInfo = stat(root) ?: return
        if (!OsConstants.S_ISDIR(rootInfo.st_mode)) throw IOException("Expected legacy data directory")
        val stack = ArrayDeque<Pair<Directory, File>>()
        stack.addLast(Directory(open(root, directory = true), "") to root)
        try {
            while (stack.isNotEmpty()) {
                val (current, target) = stack.last
                if (!current.names.hasNext()) {
                    stack.removeLast().first.close()
                    try {
                        Os.remove(target.path)
                    } catch (error: ErrnoException) {
                        if (error.errno != OsConstants.ENOENT) throw error
                    }
                    continue
                }
                val name = current.names.next()
                val child = File(current.path, name)
                val info = stat(child) ?: continue
                val childTarget = File(target, name)
                if (OsConstants.S_ISDIR(info.st_mode)) {
                    stack.addLast(Directory(open(child, directory = true), "") to childTarget)
                } else {
                    try {
                        Os.remove(childTarget.path)
                    } catch (error: ErrnoException) {
                        if (error.errno != OsConstants.ENOENT) throw error
                    }
                }
            }
        } finally {
            while (stack.isNotEmpty()) stack.removeLast().first.close()
        }
    }

    private class ArchiveStream(output: OutputStream) : ZipOutputStream(BufferedOutputStream(output, BUFFER_SIZE)) {
        var aborted = false
        // ZipOutputStream.close() 会再调用 finish()。中止时仍须释放压缩器和输出流。
        override fun finish() { if (!aborted) super.finish() }
    }

    /** 系统收回 Activity 的授权后，导出线程仍需删除目标半成品。仅持有所选文档的写权限。 */
    private fun retainDestination(uri: Uri): Closeable? {
        val write = Intent.FLAG_GRANT_WRITE_URI_PERMISSION
        return try {
            if (resolver.persistedUriPermissions.any { it.uri == uri && it.isWritePermission }) return null
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                application.grantUriPermission(application.packageName, uri, write)
                Closeable { application.revokeUriPermission(application.packageName, uri, write) }
            } else {
                // Android 7 缺少按包撤回临时授权的 API，仅释放本次取得的 SAF 授权。
                resolver.takePersistableUriPermission(uri, write)
                Closeable { resolver.releasePersistableUriPermission(uri, write) }
            }
        } catch (_: SecurityException) {
            // 部分提供方只授予 Activity 临时访问权限，仍可正常流式导出。
            null
        }
    }

    fun export(uri: Uri, cancelled: AtomicBoolean, onProgress: (JSObject) -> Unit): JSObject {
        require(uri.scheme == ContentResolver.SCHEME_CONTENT) { "Expected a document URI" }
        fun checkCancelled() {
            if (cancelled.get()) throw CancellationException()
        }
        var totalBytes = 0L
        var totalFiles = 0
        var processedBytes = 0L
        var processedFiles = 0
        fun progress(phase: String) = JSObject()
            .put("phase", phase).put("processedBytes", processedBytes).put("totalBytes", totalBytes)
            .put("processedFiles", processedFiles).put("totalFiles", totalFiles)

        var completed = false
        var grant: Closeable? = null
        try {
            grant = retainDestination(uri)
            checkCancelled()
            onProgress(progress("preparing"))
            var lastProgress = SystemClock.elapsedRealtime()
            fun reportExporting() {
                val now = SystemClock.elapsedRealtime()
                if (now - lastProgress >= PROGRESS_INTERVAL_MS) {
                    onProgress(progress("exporting"))
                    lastProgress = now
                }
            }
            walk(::checkCancelled) { _, _, size ->
                totalBytes += size
                totalFiles++
                false
            }
            checkCancelled()
            if (totalFiles == 0) throw IOException("No legacy data files found")
            reportExporting()

            val buffer = ByteArray(BUFFER_SIZE)
            val output = resolver.openOutputStream(uri, "w") ?: throw IOException("Cannot open the destination document")
            output.use { raw ->
                // BufferedOutputStream 按块写入；海量条目的中央目录在 finish() 期间也能取消。
                val destination = object : FilterOutputStream(raw) {
                    override fun write(bytes: ByteArray, offset: Int, length: Int) {
                        checkCancelled()
                        out.write(bytes, offset, length)
                    }
                }
                ArchiveStream(destination).use { zip ->
                    zip.setLevel(Deflater.BEST_SPEED)
                    try {
                        walk(::checkCancelled, { path ->
                            zip.putNextEntry(ZipEntry(path))
                            zip.closeEntry()
                        }) { file, path, _ ->
                            ParcelFileDescriptor.AutoCloseInputStream(open(file, directory = false)).use { input ->
                                zip.putNextEntry(ZipEntry(path))
                                while (true) {
                                    checkCancelled()
                                    val count = input.read(buffer)
                                    if (count == -1) break
                                    zip.write(buffer, 0, count)
                                    processedBytes += count
                                    reportExporting()
                                }
                                zip.closeEntry()
                            }
                            processedFiles++
                            reportExporting()
                            false
                        }
                        checkCancelled()
                        if (processedFiles != totalFiles || processedBytes != totalBytes) {
                            throw IOException("Legacy data changed during export")
                        }
                        zip.finish()
                        zip.flush()
                    } catch (error: Throwable) {
                        zip.aborted = true
                        throw error
                    }
                }
            }
            checkCancelled()
            val result = JSObject().put("status", "completed").put("bytes", processedBytes).put("files", processedFiles)
            completed = true
            return result
        } catch (error: OutOfMemoryError) {
            throw IOException("Insufficient memory for the ZIP directory", error)
        } finally {
            // CREATE_DOCUMENT 在统计开始前就可能创建了文件。
            if (!completed) runCatching { DocumentsContract.deleteDocument(resolver, uri) }
            runCatching { grant?.close() }
        }
    }
}
