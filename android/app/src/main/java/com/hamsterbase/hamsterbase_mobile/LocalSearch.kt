package com.hamsterbase.hamsterbase_mobile

import android.content.Context
import org.json.JSONObject
import java.io.File
import java.util.UUID

internal object LocalSearch {
    init { System.loadLibrary("hamstersearch") }

    private external fun execute(path: ByteArray, dictionary: ByteArray, sql: ByteArray, input: ByteArray): ByteArray

    @Synchronized
    fun run(context: Context, database: File, op: String, input: String): String {
        val commands = JSONObject(context.assets.open("commands.json").bufferedReader().use { it.readText() })
        require(op != "schema" && commands.has(op))
        fun statements(name: String): List<String> = commands.getJSONArray(name).let { list ->
            (0 until list.length()).map { list.getString(it) }
        }
        val sql = (statements("schema") + "BEGIN" + statements(op) + "COMMIT").joinToString(";")
        val dict = if (op == "find") dictionary(context).path else ""
        database.parentFile!!.mkdirs()
        val rows = execute(database.path.toByteArray(), dict.toByteArray(), sql.toByteArray(), input.toByteArray()).decodeToString()
        check(!rows.startsWith("!")) { rows.drop(1) }
        return rows
    }

    private fun dictionary(context: Context): File {
        val directory = File(context.noBackupFilesDir, "jieba-v0.7.1")
        if (directory.isDirectory) return directory
        val staging = File(context.noBackupFilesDir, "jieba-" + UUID.randomUUID())
        check(staging.mkdir())
        try {
            for (name in listOf("jieba.dict", "user.dict", "hmm_model", "idf", "stop_words")) {
                val filename = "$name.utf8"
                context.assets.open("dict/$filename").use { input ->
                    File(staging, filename).outputStream().use { output -> input.copyTo(output) }
                }
            }
            check(staging.renameTo(directory))
        } finally {
            staging.deleteRecursively()
        }
        return directory
    }
}
