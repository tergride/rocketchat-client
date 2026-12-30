package org.rcclient.device

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

// All calls run on the same worker. A batch may include many IPC chunks, but only
// the last call commits it. A process death rolls the complete transaction back.
internal class LocalRecords(context: Context) {
    private val directory = context.noBackupFilesDir
    private val db = SQLiteDatabase.openOrCreateDatabase(File(directory, "records-v1.db"), null)
    private var writer: String? = null

    init {
        db.setForeignKeyConstraintsEnabled(true)
        db.execSQL("""CREATE TABLE IF NOT EXISTS records (
            id TEXT PRIMARY KEY, account TEXT NOT NULL, kind TEXT NOT NULL, bucket TEXT NOT NULL,
            stamp INTEGER NOT NULL, meta TEXT NOT NULL, header TEXT NOT NULL, parts INTEGER NOT NULL)""")
        db.execSQL("CREATE INDEX IF NOT EXISTS by_account ON records(account,id)")
        db.execSQL("CREATE INDEX IF NOT EXISTS by_kind ON records(kind,id)")
        db.execSQL("CREATE INDEX IF NOT EXISTS by_time ON records(bucket,stamp,id)")
        db.execSQL("""CREATE TABLE IF NOT EXISTS bodies (
            id TEXT REFERENCES records(id) ON DELETE CASCADE, part INTEGER, data BLOB NOT NULL,
            PRIMARY KEY(id,part))""")
    }

    private fun finish(commit: Boolean) {
        try {
            if (commit) db.setTransactionSuccessful()
        } finally {
            writer = null
            db.endTransaction()
        }
    }

    fun request(query: JSONObject): String {
        val op = query.getString("op")
        if (op == "open") {
            // A reloaded WebView may have left an unfinished batch on this worker.
            if (writer != null) finish(false)
            return db.version.toString()
        }
        if (op == "cleaned") {
            check(writer == null && db.version == 1)
            db.version = 2
            return "null"
        }
        if (op == "begin" || op == "batch") {
            check(writer == null)
            val token = query.getString("token")
            db.beginTransaction()
            writer = token
            if (op == "begin") return "null"
        }
        if (writer == null) {
            return when (op) {
                "space" -> directory.usableSpace.toString()
                "list" -> list(query).toString()
                "read" -> read(query).toString()
                else -> error("invalid read")
            }
        }
        check(writer == query.getString("token"))
        try {
            when (op) {
                "write" -> write(query)
                "batch" -> {
                    write(query)
                    finish(true)
                }
                "commit" -> {
                    if (query.optBoolean("migrate")) {
                        check(db.version == 0)
                        db.rawQuery("SELECT count(*) FROM records", null).use {
                            check(it.moveToFirst() && it.getLong(0) == query.getLong("count"))
                        }
                        db.rawQuery("""SELECT 1 FROM records r WHERE r.parts !=
                            (SELECT count(*) FROM bodies b WHERE b.id=r.id) LIMIT 1""", null).use {
                            check(!it.moveToFirst())
                        }
                        db.version = 1
                    }
                    finish(true)
                }
                "abort" -> finish(false)
                else -> error("invalid write")
            }
        } catch (failure: Exception) {
            if (writer != null) finish(false)
            throw failure
        }
        return "null"
    }

    private fun write(query: JSONObject) {
        val remove = query.getJSONArray("remove")
        for (i in 0 until remove.length()) {
            db.delete("records", "id=?", arrayOf(remove.getString(i)))
        }
        val rows = query.getJSONArray("rows")
        for (i in 0 until rows.length()) {
            val row = rows.getJSONObject(i)
            val id = row.getString("id")
            val part = row.getInt("part")
            if (part == 0) {
                val meta = row.getJSONObject("meta")
                val kind = meta.getString("kind")
                require(meta.getString("id") == id && kind != "media")
                val key = JSONArray(id)
                require(key.getString(0) == meta.getString("account") && key.getString(1) == kind)
                db.delete("records", "id=?", arrayOf(id))
                db.execSQL("INSERT INTO records VALUES (?,?,?,?,?,?,?,?)", arrayOf(
                    id, meta.getString("account"), kind, meta.getString("group"),
                    meta.getLong("time"), meta.toString(), row.getString("header"), row.getInt("parts")
                ))
            }
            val bytes = Base64.decode(row.getString("data"), Base64.NO_WRAP)
            db.execSQL("INSERT INTO bodies VALUES (?,?,?)", arrayOf(id, part, bytes))
        }
    }

    private fun list(q: JSONObject): JSONArray {
        val args = mutableListOf<String>()
        val where = mutableListOf<String>()
        fun match(key: String, column: String) {
            if (q.has(key)) {
                where.add("$column=?")
                args.add(q.getString(key))
            }
        }
        match("group", "bucket")
        match("account", "account")
        match("kind", "kind")
        val history = q.optBoolean("history")
        if (q.has("after")) {
            where.add("id>?")
            args.add(q.getString("after"))
        }
        q.optJSONObject("before")?.let {
            where.add("(stamp < ? OR (stamp = ? AND id < ?))")
            val time = it.getLong("time").toString()
            args.addAll(listOf(time, time, it.getString("id")))
        }
        val order = if (history) "stamp DESC,id DESC" else "id"
        val limit = q.getInt("limit").coerceIn(1, 512)
        val rows = JSONArray()
        db.query("records", arrayOf("meta"), where.takeIf { it.isNotEmpty() }?.joinToString(" AND "),
            args.toTypedArray(), null, null, order, limit.toString()).use {
            while (it.moveToNext()) rows.put(JSONObject(it.getString(0)))
        }
        return rows
    }

    private fun read(q: JSONObject): JSONArray {
        val ids = q.getJSONArray("ids")
        val part = q.getInt("part").toString()
        val rows = JSONArray()
        var bytes = 0
        for (i in 0 until ids.length()) {
            db.rawQuery("""SELECT header,parts,data FROM records JOIN bodies USING(id)
                WHERE records.id=? AND part=?""", arrayOf(ids.getString(i), part)).use {
                if (it.moveToFirst()) {
                    val data = Base64.encodeToString(it.getBlob(2), Base64.NO_WRAP)
                    bytes += data.length
                    rows.put(JSONObject().put("header", it.getString(0)).put("parts", it.getInt(1)).put("data", data))
                } else rows.put(JSONObject.NULL)
            }
            if (bytes >= 256 * 1024) break
        }
        return rows
    }
}
