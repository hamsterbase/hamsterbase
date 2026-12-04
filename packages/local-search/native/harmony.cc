#include "search.h"
#include <napi/native_api.h>
#include <string>

// 调用方在 TaskPool 中执行，耗时的建库和查询不会阻塞 ArkUI。
static napi_value execute(napi_env env, napi_callback_info info) {
  size_t argc = 4;
  napi_value args[4];
  std::string input[4];
  if (napi_get_cb_info(env, info, &argc, args, nullptr, nullptr) != napi_ok || argc != 4)
    goto invalid;
  for (size_t i = 0; i < argc; ++i) {
    size_t size = 0;
    if (napi_get_value_string_utf8(env, args[i], nullptr, 0, &size) != napi_ok)
      goto invalid;
    input[i].resize(size + 1);
    if (napi_get_value_string_utf8(env, args[i], &input[i][0], size + 1, &size) != napi_ok)
      goto invalid;
  }
  {
    char *rows = hb_search_execute(input[0].c_str(), input[1].c_str(),
                                   input[2].c_str(), input[3].c_str());
    napi_value result = nullptr;
    if (!rows || rows[0] == '!')
      napi_throw_error(env, nullptr, "Search operation failed");
    else
      napi_create_string_utf8(env, rows, NAPI_AUTO_LENGTH, &result);
    hb_search_free(rows);
    return result;
  }
invalid:
  napi_throw_type_error(env, nullptr, "Expected four strings");
  return nullptr;
}

static napi_value init(napi_env env, napi_value exports) {
  napi_property_descriptor method = {"execute", nullptr, execute, nullptr, nullptr,
                                      nullptr, napi_default, nullptr};
  napi_define_properties(env, exports, 1, &method);
  return exports;
}

static napi_module module = {1, 0, nullptr, init, "hamstersearch", nullptr, {nullptr}};
__attribute__((constructor)) static void registerModule() { napi_module_register(&module); }
