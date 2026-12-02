#include "search.h"
#include "sqlite3.h"
#include <mutex>
#include <string>

extern "C" int sqlite3_simple_init(sqlite3 *, char **,
                                   const sqlite3_api_routines *);

static int execute(sqlite3 *db, const char *sql, const char *input,
                   std::string &result) {
  while (*sql) {
    sqlite3_stmt *statement = nullptr;
    const char *tail = nullptr;
    int rc = sqlite3_prepare_v2(db, sql, -1, &statement, &tail);
    if (rc != SQLITE_OK)
      return rc;
    sql = tail;
    if (!statement)
      continue;
    if (sqlite3_bind_parameter_count(statement))
      rc = sqlite3_bind_text(statement, 1, input, -1, SQLITE_STATIC);
    if (rc == SQLITE_OK) {
      while ((rc = sqlite3_step(statement)) == SQLITE_ROW) {
        const unsigned char *text = sqlite3_column_text(statement, 0);
        if (text)
          result.assign(reinterpret_cast<const char *>(text));
      }
    }
    sqlite3_finalize(statement);
    if (rc != SQLITE_DONE)
      return rc;
  }
  return SQLITE_OK;
}

char *hb_search_execute(const char *path, const char *dictionary,
                        const char *sql, const char *input) {
  // libsimple 的词典为进程级对象，各资料库共用同一条搜索队列。
  static std::mutex mutex;
  std::lock_guard<std::mutex> guard(mutex);
  sqlite3 *db = nullptr;
  int rc = sqlite3_open_v2(path, &db,
                           SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE, nullptr);
  std::string result = "[]";
  if (rc == SQLITE_OK) {
    sqlite3_busy_timeout(db, 3000);
    rc = sqlite3_simple_init(db, nullptr, nullptr);
  }
  if (rc == SQLITE_OK && dictionary && *dictionary) {
    std::string ignored;
    rc = execute(db, "SELECT jieba_dict(?)", dictionary, ignored);
  }
  if (rc == SQLITE_OK)
    rc = execute(db, sql, input, result);
  char *output = rc == SQLITE_OK ? sqlite3_mprintf("%s", result.c_str())
                                 : sqlite3_mprintf("!%s", sqlite3_errmsg(db));
  sqlite3_close(db); // 未完成的事务自动回滚
  return output;
}
void hb_search_free(char *result) { sqlite3_free(result); }
