// Zig 交叉链接 glibc 共享库时没有 crtbeginS 的析构回调。
// SQLite 会在关闭连接时 dlclose，先释放本库通过 __cxa_atexit 登记的对象。
extern "C" {
extern void *__dso_handle __attribute__((visibility("hidden")));
void __cxa_finalize(void *);
}

__attribute__((destructor)) static void finalizeExtension() {
  __cxa_finalize(&__dso_handle);
}
