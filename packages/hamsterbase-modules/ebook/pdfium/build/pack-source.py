"""Create a reproducible PDFium source distribution from a checkout with its DEPS synced."""
import gzip
import hashlib
import io
import json
import pathlib
import subprocess
import sys
import tarfile

source = pathlib.Path(sys.argv[1]).resolve()
destination = pathlib.Path(__file__).resolve().parents[1] / "source"
manifest = json.loads((destination / "lock.json").read_text())
archive = destination / "pdfium-source.tar.gz"
temporary = archive.with_suffix(".tmp")

with temporary.open("wb") as stream, gzip.GzipFile(fileobj=stream, filename="", mode="wb", mtime=0) as zipped, tarfile.open(fileobj=zipped, mode="w|") as output:
    for folder, entry in manifest["repositories"].items():
        prefix = "" if folder == "." else folder + "/"
        command = ["git", "-C", str(source / folder), "archive", "--format=tar", "--prefix=" + prefix, entry["revision"], *entry.get("paths", [])]
        with subprocess.Popen(command, stdout=subprocess.PIPE) as process:
            with tarfile.open(fileobj=process.stdout, mode="r|") as tree:
                for item in tree:
                    if item.isdir():
                        continue
                    item.mtime = 0
                    item.uid = item.gid = 0
                    item.uname = item.gname = ""
                    item.pax_headers = {}
                    output.addfile(item, tree.extractfile(item) if item.isfile() else None)
            if process.wait():
                raise SystemExit("git archive failed for " + folder)
    for name, digest in manifest["tools"].items():
        data = (source / name).read_bytes()
        if hashlib.sha256(data).hexdigest() != digest:
            raise SystemExit("Tool checksum mismatch: " + name)
        file = tarfile.TarInfo(name)
        file.size = len(data)
        file.mode = 0o755 if pathlib.Path(name).name in ("gn", "ninja") else 0o644
        output.addfile(file, io.BytesIO(data))
temporary.replace(archive)
manifest["archiveSha256"] = hashlib.sha256(archive.read_bytes()).hexdigest()
(destination / "lock.json").write_text(json.dumps(manifest, indent=2) + "\n")
