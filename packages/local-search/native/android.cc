#include "search.h"
#include <cstring>
#include <jni.h>
#include <string>

static std::string utf8(JNIEnv *env, jbyteArray bytes) {
  std::string value(env->GetArrayLength(bytes), '\0');
  env->GetByteArrayRegion(bytes, 0, value.size(),
                          reinterpret_cast<jbyte *>(&value[0]));
  return value;
}

extern "C" JNIEXPORT jbyteArray JNICALL
Java_com_hamsterbase_hamsterbase_1mobile_LocalSearch_execute(
    JNIEnv *env, jobject, jbyteArray path, jbyteArray dict, jbyteArray sql,
    jbyteArray input) {
  char *result =
      hb_search_execute(utf8(env, path).c_str(), utf8(env, dict).c_str(),
                        utf8(env, sql).c_str(), utf8(env, input).c_str());
  if (!result)
    return nullptr;
  auto length = static_cast<jsize>(strlen(result));
  auto output = env->NewByteArray(length);
  if (output)
    env->SetByteArrayRegion(output, 0, length,
                            reinterpret_cast<const jbyte *>(result));
  hb_search_free(result);
  return output;
}
