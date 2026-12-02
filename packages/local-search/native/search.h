#pragma once
#ifdef __cplusplus
extern "C" {
#endif
// sql 仅来自包内固定命令。成功返回 JSON，失败返回以 ! 开头的错误。
char *hb_search_execute(const char *path, const char *dictionary,
                        const char *sql, const char *input);
void hb_search_free(char *result);
#ifdef __cplusplus
}
#endif
