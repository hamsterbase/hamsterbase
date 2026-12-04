"""维护者更新仓库内的二进制时运行。日常开发和打包直接使用已有产物。"""

from pathlib import Path
from tempfile import TemporaryDirectory
from concurrent.futures import ThreadPoolExecutor
import argparse
import hashlib
import shutil
import subprocess

root = Path(__file__).resolve().parents[1]
args = argparse.ArgumentParser()
args.add_argument("--simple", required=True, type=Path)
args.add_argument("--jieba", required=True, type=Path)
args.add_argument(
    "--platform",
    nargs="+",
    choices=("harmony", "macos", "ios", "android", "windows", "linux"),
    default=["macos", "ios", "android", "windows", "linux"],
)
args.add_argument(
    "--zig", default="zig", help="Windows 和 Linux 使用 Zig 0.14.1 交叉编译"
)
args.add_argument(
    "--sqlite", type=Path, help="Android 和鸿蒙所用的 SQLite amalgamation 源码目录"
)
args.add_argument("--ndk", type=Path, help="Android NDK 的目录")
args.add_argument("--harmony-native", type=Path, help="鸿蒙 SDK 的 openharmony/native 目录")
opts = args.parse_args()
simple, jieba = opts.simple.resolve(), opts.jieba.resolve()
platforms = set(opts.platform)
sqlite = opts.sqlite.resolve() if opts.sqlite else simple / "contrib/sqlite3"
if "harmony" in platforms and not (opts.harmony_native and opts.sqlite):
    args.error("鸿蒙需要 --harmony-native 和 --sqlite")
if "android" in platforms and not (opts.ndk and opts.sqlite):
    args.error("Android 需要 --ndk 和 --sqlite")
if platforms & {"windows", "linux"}:
    if not shutil.which(opts.zig):
        args.error("交叉编译需要 Zig 0.14.1，可通过 --zig 指定可执行文件")
    version = subprocess.check_output([opts.zig, "version"], text=True).strip()
    if version != "0.14.1":
        args.error(f"需要 Zig 0.14.1，当前版本为 {version}")


def run(*command):
    subprocess.run([str(x) for x in command], check=True)


for repo, commit in [
    (simple, "4ed008934495fc55ff4bf6620bba58311988b23e"),
    (jieba, "194c144d8b5ed1baf3190d07c5226e804454ab47"),
]:
    if (
        subprocess.check_output(
            ["git", "-C", repo, "rev-parse", "HEAD"], text=True
        ).strip()
        != commit
    ):
        raise ValueError(f"源码版本不符 {repo}")
if (
    platforms & {"android", "harmony"}
    and '#define SQLITE_VERSION        "3.54.1"'
    not in (sqlite / "sqlite3.h").read_text()
):
    raise ValueError("Android 和鸿蒙使用 SQLite 3.54.1")


def compile_target(spec):
    platform, arch, target = spec
    out = temp / (platform + arch)
    out.mkdir()
    cc = ["xcrun", "--sdk", platform, "clang", "-target", target]
    cxx = ["xcrun", "--sdk", platform, "clang++", "-target", target]
    if platform == "android":
        tools = opts.ndk.resolve() / "toolchains/llvm/prebuilt/darwin-x86_64/bin"
        cc, cxx = [tools / (target + "-clang")], [tools / (target + "-clang++")]
    if platform == "harmony":
        native = opts.harmony_native.resolve()
        common = ["--target=" + target, "--sysroot=" + str(native / "sysroot")]
        cc = [native / "llvm/bin/clang", *common]
        cxx = [native / "llvm/bin/clang++", *common]
    cross = platform in {"windows", "linux"}
    if cross:
        cxx = [opts.zig, "c++", "-target", target]
    headers = win_jieba if platform == "windows" else common_jieba
    flags = [
        "-O3",
        "-DNDEBUG",
        "-fPIC",
        "-DUSE_JIEBA=1",
        "-std=c++14",
        "-I" + str(simple / "contrib/sqlite3" if cross else sqlite),
        "-I" + str(headers / "include"),
        "-I" + str(jieba / "deps"),
        "-I" + str(temp / "gen/_cmrc/include"),
    ]
    flags.extend(
        [
            f"-ffile-prefix-map={simple}=simple",
            f"-ffile-prefix-map={jieba}=cppjieba",
            f"-ffile-prefix-map={temp}=build",
        ]
    )
    inputs = sorted((simple / "src").glob("*.cc")) + [
        p for p in (temp / "gen/__cmrc_pinyin").rglob("*.cpp") if p.name != "lib_.cpp"
    ]
    if platform == "linux":
        inputs.append(root / "native/linux-finalize.cc")
    if platform == "windows":
        flags.extend(["-std=c++17", "-D_LIBCPP_ENABLE_CXX17_REMOVED_BINDERS"])
    if platform in {"android", "harmony", "iphoneos", "iphonesimulator"}:
        flags.append("-DSQLITE_CORE")
        inputs.append(root / "native/search.cc")
    if platform == "android":
        inputs.append(root / "native/android.cc")
    if platform == "harmony":
        inputs.append(root / "native/harmony.cc")
    objects = []
    for i, source in enumerate(inputs):
        obj = out / f"{i}.o"
        run(*cxx, *flags, "-c", source, "-o", obj)
        objects.append(obj)
    if platform in {"android", "harmony"}:
        obj = out / "sqlite.o"
        run(
            *cc,
            "-O2",
            "-DNDEBUG",
            "-fPIC",
            "-fvisibility=hidden",
            "-DSQLITE_ENABLE_FTS5",
            "-DSQLITE_OMIT_LOAD_EXTENSION",
            "-DSQLITE_TEMP_STORE=2",
            "-c",
            sqlite / "sqlite3.c",
            "-o",
            obj,
        )
        dest = stage / platform / arch / "libhamstersearch.so"
        dest.parent.mkdir(parents=True, exist_ok=True)
        run(
            *cxx,
            "-shared",
            "-static-libstdc++",
            *(["-lace_napi.z"] if platform == "harmony" else []),
            "-Wl,-z,max-page-size=16384",
            "-Wl,-Bsymbolic",
            "-Wl,--exclude-libs,ALL",
            "-s",
            *objects,
            obj,
            "-lm",
            "-ldl",
            "-o",
            dest,
        )
    elif cross:
        name = "simple.dll" if platform == "windows" else "libsimple.so"
        node_platform = "win32" if platform == "windows" else "linux"
        dest = stage / "desktop" / (node_platform + "-" + arch) / name
        dest.parent.mkdir(parents=True, exist_ok=True)
        if platform == "windows":
            exports = [temp / "simple.def"]
        else:
            exports = [f"-Wl,--version-script={temp}/simple.map"]
        run(*cxx, "-shared", "-O3", "-s", *objects, *exports, "-o", out / name)
        shutil.copy2(out / name, dest)
    elif platform == "macosx":
        dest = stage / "desktop" / ("darwin-" + arch) / "libsimple.dylib"
        dest.parent.mkdir(parents=True, exist_ok=True)
        run(
            *cxx,
            "-dynamiclib",
            "-install_name",
            "@rpath/libsimple.dylib",
            *objects,
            "-o",
            dest,
        )
        run("strip", "-x", dest)
        run("codesign", "--force", "--sign", "-", dest)
    else:
        run("xcrun", "libtool", "-static", "-o", out / "libHamsterSearch.a", *objects)


with TemporaryDirectory() as work:
    temp = Path(work)
    stage = temp / "artifacts"
    common_jieba = temp / "cppjieba"
    shutil.copytree(jieba / "include", common_jieba / "include")
    subprocess.run(
        ["patch", "-p1", "-i", root / "native/single-dictionary-path.patch"],
        cwd=common_jieba,
        check=True,
    )
    if "windows" in platforms:
        # cppjieba 用 UTF-8 窄字符串打开词典，Windows 用户名和安装路径需要宽字符。
        win_jieba = temp / "windows-jieba"
        shutil.copytree(common_jieba, win_jieba)
        subprocess.run(
            ["patch", "-p1", "-i", root / "native/windows-dictionary-paths.patch"],
            cwd=win_jieba,
            check=True,
        )
        (temp / "simple.def").write_text("EXPORTS\n  sqlite3_simple_init\n")
    if "linux" in platforms:
        (temp / "simple.map").write_text(
            "{ global: sqlite3_simple_init; local: *; };\n"
        )
    shutil.copy(simple / "contrib/pinyin.txt", temp / "pinyin.txt")
    (temp / "CMakeLists.txt").write_text(f'''cmake_minimum_required(VERSION 3.19)
project(Resources CXX)
include("{simple}/contrib/CMakeRC.cmake")
cmrc_add_resource_library(pinyin NAMESPACE pinyin_text PREFIX contrib pinyin.txt)
''')
    run("cmake", "-S", temp, "-B", temp / "gen")
    run("cmake", "--build", temp / "gen")
    targets = [
        ("windows", "ia32", "x86-windows-gnu"),
        ("windows", "x64", "x86_64-windows-gnu"),
        ("windows", "arm64", "aarch64-windows-gnu"),
        ("linux", "x64", "x86_64-linux-gnu.2.28"),
        ("linux", "arm64", "aarch64-linux-gnu.2.28"),
        ("macosx", "arm64", "arm64-apple-macos12"),
        ("macosx", "x64", "x86_64-apple-macos12"),
        ("iphoneos", "arm64", "arm64-apple-ios17.4"),
        ("iphonesimulator", "arm64", "arm64-apple-ios17.4-simulator"),
        ("iphonesimulator", "x64", "x86_64-apple-ios17.4-simulator"),
        ("harmony", "arm64-v8a", "aarch64-linux-ohos"),
        ("harmony", "x86_64", "x86_64-linux-ohos"),
        ("android", "arm64-v8a", "aarch64-linux-android24"),
        ("android", "armeabi-v7a", "armv7a-linux-androideabi24"),
        ("android", "x86_64", "x86_64-linux-android24"),
        ("android", "x86", "i686-linux-android24"),
    ]
    groups = {"macosx": "macos", "iphoneos": "ios", "iphonesimulator": "ios"}
    targets = [t for t in targets if groups.get(t[0], t[0]) in platforms]
    with ThreadPoolExecutor(max_workers=4) as pool:
        list(pool.map(compile_target, targets))
    for sdk in ["iphoneos", "iphonesimulator"] if "ios" in platforms else []:
        dest = stage / "ios" / sdk / "libHamsterSearch.a"
        dest.parent.mkdir(parents=True, exist_ok=True)
        run(
            "lipo", "-create", *temp.glob(sdk + "*/libHamsterSearch.a"), "-output", dest
        )

    dict_dir = stage / "search-data/dict"
    dict_dir.mkdir(parents=True)
    for source in (jieba / "dict").glob("*.utf8"):
        shutil.copy2(source, dict_dir / source.name)
    manifest = root / "SHA256SUMS"
    sums = {
        name: sha
        for sha, name in (
            line.split("  ", 1) for line in manifest.read_text().splitlines()
        )
    }
    for source in stage.rglob("*"):
        if source.is_file():
            relative = source.relative_to(stage)
            destination = root / relative
            destination.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(source, destination)
            sums[relative.as_posix()] = hashlib.sha256(source.read_bytes()).hexdigest()
    manifest.write_text("".join(f"{sums[name]}  {name}\n" for name in sorted(sums)))
