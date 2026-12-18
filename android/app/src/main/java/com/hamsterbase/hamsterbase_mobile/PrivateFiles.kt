package com.hamsterbase.hamsterbase_mobile

import android.system.ErrnoException
import android.system.Os
import android.system.OsConstants
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException

/** 所有路径都是 filesDir 下的相对路径。lstat 包括叶节点，打开文件时再次禁止跟随链接。 */
internal class PrivateFiles(private val root: File) {
    private val temporary = Regex("""^\..*tmp-[0-9a-fA-F-]{36}(-(in|out|capture\.mht))?$""")

    fun resolve(path: String): File {
        val parts = path.split('/')
        require(parts.none { it.isEmpty() || it == "." || it == ".." || '\\' in it || '\u0000' in it })
        require(parts.first() in setOf("libraries", "replicas") ||
            (parts.size == 1 && (path == "state.json" || temporary.matches(path))))
        var current = root
        for (part in parts) {
            current = File(current, part)
            stat(current)
        }
        return current
    }

    private fun stat(file: File) = try {
        Os.lstat(file.path).also { require(!OsConstants.S_ISLNK(it.st_mode)) { "Symbolic link" } }
    } catch (error: ErrnoException) {
        if (error.errno != OsConstants.ENOENT) throw error
        null
    }

    fun input(file: File): FileInputStream? = try {
        val fd = Os.open(file.path, OsConstants.O_RDONLY or OsConstants.O_NOFOLLOW, 0)
        // ParcelFileDescriptor 接管原始描述符；FileInputStream(fd) 在 Android 上不取得所有权。
        val copy = try {
            if (!OsConstants.S_ISREG(Os.fstat(fd).st_mode)) throw IOException("Expected regular file")
            android.os.ParcelFileDescriptor.dup(fd)
        } finally { Os.close(fd) }
        android.os.ParcelFileDescriptor.AutoCloseInputStream(copy)
    } catch (error: ErrnoException) {
        if (error.errno != OsConstants.ENOENT) throw error
        null
    }

    fun output(file: File): FileOutputStream {
        val parent = file.parentFile!!
        if (!parent.mkdirs() && !parent.isDirectory) throw IOException("Cannot create parent directory")
        val fd = Os.open(file.path, OsConstants.O_WRONLY or OsConstants.O_CREAT or
            OsConstants.O_TRUNC or OsConstants.O_NOFOLLOW, 384)
        val copy = try { android.os.ParcelFileDescriptor.dup(fd) } finally { Os.close(fd) }
        return android.os.ParcelFileDescriptor.AutoCloseOutputStream(copy)
    }

    fun rename(source: File, destination: File) {
        require(source.parentFile == destination.parentFile)
        Os.rename(source.path, destination.path)
    }

    fun remove(file: File) {
        val type = stat(file)?.st_mode ?: return
        if (OsConstants.S_ISDIR(type)) throw IOException("Expected regular file")
        try { Os.remove(file.path) } catch (error: ErrnoException) {
            if (error.errno != OsConstants.ENOENT) throw error
        }
    }

    fun children(directory: File): List<Pair<File, Boolean>> {
        val type = stat(directory)?.st_mode ?: return emptyList()
        if (!OsConstants.S_ISDIR(type)) throw IOException("Expected directory")
        val entries = directory.listFiles() ?: if (stat(directory) == null) return emptyList()
            else throw IOException("Cannot list directory")
        return entries.mapNotNull { file ->
            val child = stat(file)?.st_mode ?: return@mapNotNull null
            when {
                OsConstants.S_ISDIR(child) -> file to true
                OsConstants.S_ISREG(child) -> file to false
                else -> throw IOException("Unsupported file type")
            }
        }
    }

    fun size(directory: File): Long = children(directory).sumOf { (file, isDirectory) ->
        if (isDirectory) size(file) else stat(file)?.st_size ?: 0L
    }

    fun removeTree(directory: File) {
        if (stat(directory) == null) return
        children(directory).forEach { (file, dir) -> if (dir) removeTree(file) else remove(file) }
        Os.remove(directory.path)
    }

    private fun clean(directory: File, before: Long) {
        children(directory).forEach { (file, dir) ->
            if (temporary.matches(file.name)) {
                // 后台遍历可能遇到本次启动刚创建的临时文件，秒级时间戳相同也保留。
                val modified = stat(file)?.st_mtime ?: return@forEach
                if (modified < before) {
                    if (dir) removeTree(file) else remove(file)
                }
            } else if (dir) clean(file, before)
        }
    }

    fun cleanLibraryTemporaryFiles(before: Long) {
        clean(resolve("libraries"), before)
        clean(resolve("replicas"), before)
    }

    fun cleanRootTemporaryFiles() {
        // filesDir 还包含系统和 Capacitor 自己的文件，不遍历这些目录。
        val entries = root.listFiles() ?: throw IOException("Cannot list private files")
        entries.filter { temporary.matches(it.name) }.forEach { remove(resolve(it.name)) }
    }
}
