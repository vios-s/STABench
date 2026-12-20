#!/usr/bin/env python3
"""Download the pinned third-party files this page needs.

The page ships no third-party binaries in its sources. This script fetches
them from their official sources, checks every file against a pinned
SHA-256, and saves each licence next to the files it covers:

    vendor/gsap.min.js, vendor/Observer.min.js     GSAP 3.15.1 (npm tarball)
    vendor/GSAP-LICENSE.txt                         licence notice (see below)
    assets/fonts/IBMPlexSans-<Weight>-Latin1.woff2  IBM Plex Sans 2.0.0, 400 500 600 700
    assets/fonts/IBMPlexSans-<Weight>-Pi.woff2      (npm @ibm/plex-sans, IBM's own package;
    assets/fonts/OFL-IBMPlexSans.txt                 Latin1 + Pi split files)
    assets/fonts/PixelifySans-Variable.ttf          google/fonts ofl/pixelifysans (wght 400-700)
    assets/fonts/OFL-PixelifySans.txt
    assets/fonts/Silkscreen-Regular.ttf             google/fonts ofl/silkscreen
    assets/fonts/OFL-Silkscreen.txt
    tools/.cache/NotoSansSC-VF.ttf                  google/fonts ofl/notosanssc (17 MB, the
    assets/fonts/OFL-NotoSansSC.txt                 source for the CJK heading subset)

Every font is under the SIL Open Font License 1.1.

Then, if fontTools and brotli are importable, it runs
tools/build-cjk-subset.py to make assets/fonts/NotoSansSC-700-subset.woff2
(Chinese headings). Without them it prints how to do that step.

Usage (Python 3.8+, standard library only):

    python tools/fetch-deps.py              # everything
    python tools/fetch-deps.py --no-cjk     # skip the 17 MB CJK source font
    python tools/fetch-deps.py --force      # download again even if present

Files already present with the right hash are skipped. A file whose hash
does not match is never written. To move to a newer version, change the URL
and the SHA-256 together, after checking the new licence.
"""

import argparse
import base64
import hashlib
import io
import pathlib
import subprocess
import sys
import tarfile
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
UA = {"User-Agent": "project-page-fetch-deps/1.0"}

GSAP_VERSION = "3.15.1"
GSAP_TGZ = "https://registry.npmjs.org/gsap/-/gsap-3.15.1.tgz"
GSAP_TGZ_SHA512 = "63yjWRFWj3QRP1UOuD8kcidCcy3nxb1mMRpwHr/xJRvPfm9GtWOXFAYUiL0ro1fgPq2nY53LR+98pAgy9BumBg=="

PLEX_VERSION = "2.0.0"
PLEX_TGZ = "https://registry.npmjs.org/@ibm/plex-sans/-/plex-sans-2.0.0.tgz"
PLEX_TGZ_SHA512 = "iGvuyYd1nBw5ojlspC+uMKvQNd1rlbPR4LX9bzn6KsnXULPemANYmHyZPlrDGDBWaJb84crU/A4rNoH5dl3/Wg=="

GOOGLE_FONTS_COMMIT = "8b0a1d0f5983c89bc2b93f1b5fb55f9e252744b5"
GOOGLE_FONTS_RAW = "https://raw.githubusercontent.com/google/fonts/" + GOOGLE_FONTS_COMMIT + "/"
GOOGLE_FONTS_CDN = "https://cdn.jsdelivr.net/gh/google/fonts@" + GOOGLE_FONTS_COMMIT + "/"

# (member inside the npm tarball, destination, sha256)
GSAP_FILES = [
    ("package/dist/gsap.min.js", "vendor/gsap.min.js",
     "3d1bea374ab1b703cc5c4105358eec63c4465efdc573931dc116e34a0a190c1b"),
    ("package/dist/Observer.min.js", "vendor/Observer.min.js",
     "280fc4a647871104a193cdbccd936654b00a6a3ae95f23249490a5d71157cf06"),
]
_PLEX = "package/fonts/split/woff2/"
PLEX_FILES = [
    (_PLEX + "IBMPlexSans-Regular-Latin1.woff2", "assets/fonts/IBMPlexSans-Regular-Latin1.woff2",
     "bdb53f2af84b15e0a742428f5e199dacc3e6fd60776f0aebd9f700e2c97c960f"),
    (_PLEX + "IBMPlexSans-Regular-Pi.woff2", "assets/fonts/IBMPlexSans-Regular-Pi.woff2",
     "3b52c2fd8715cb8526823a8d425ebc369b716c8232f5092cf38dce305b73676a"),
    (_PLEX + "IBMPlexSans-Medium-Latin1.woff2", "assets/fonts/IBMPlexSans-Medium-Latin1.woff2",
     "668a0d9eabbfac0925f431988f56222b8b989ad66a0a78e91bc5889f73fe274a"),
    (_PLEX + "IBMPlexSans-Medium-Pi.woff2", "assets/fonts/IBMPlexSans-Medium-Pi.woff2",
     "61c22214682a80c430458cda6a1b7f8c32fd46bb2bc03b405fb50fa6fdd58a2c"),
    (_PLEX + "IBMPlexSans-SemiBold-Latin1.woff2", "assets/fonts/IBMPlexSans-SemiBold-Latin1.woff2",
     "8251b7fc61b580c2f52550fa69b3c49fb94fc333815ad301ca6b1f6d15420f85"),
    (_PLEX + "IBMPlexSans-SemiBold-Pi.woff2", "assets/fonts/IBMPlexSans-SemiBold-Pi.woff2",
     "1beaaee0bfa91cf0d77e4f0b43f9bf12a1364f7cc3af05fa14f857297f2552e6"),
    (_PLEX + "IBMPlexSans-Bold-Latin1.woff2", "assets/fonts/IBMPlexSans-Bold-Latin1.woff2",
     "098277f28ccff8b6128068edc357d59cb9cb3d4e3d15d77e7757c85ba1162c73"),
    (_PLEX + "IBMPlexSans-Bold-Pi.woff2", "assets/fonts/IBMPlexSans-Bold-Pi.woff2",
     "bb7bce6ef43e051b949051fd5fc1cb669fdaa78f38452c6e90c0e49182c3332e"),
    ("package/LICENSE.txt", "assets/fonts/OFL-IBMPlexSans.txt",
     "7e6b2818edbd8f6a01ae80641cc8f16a51080d08fb4e532be3a0b6f74adb07da"),
]
# (path relative to google/fonts at GOOGLE_FONTS_COMMIT, destination, sha256)
PIXEL_FILES = [
    ("ofl/pixelifysans/PixelifySans%5Bwght%5D.ttf", "assets/fonts/PixelifySans-Variable.ttf",
     "9ba86cd010a4de309d263ceff8e8044092c9db7efda869620cb9ff1c4389e8a5"),
    ("ofl/pixelifysans/OFL.txt", "assets/fonts/OFL-PixelifySans.txt",
     "b66ba46f511a851ab09998b5a5a9fdbb102545a3864cb993095e1745996873a7"),
    ("ofl/silkscreen/Silkscreen-Regular.ttf", "assets/fonts/Silkscreen-Regular.ttf",
     "c845473330b94c2079ce9af01c51ac8ba2d99c24f4d14c039843bbb8e642ebd8"),
    ("ofl/silkscreen/OFL.txt", "assets/fonts/OFL-Silkscreen.txt",
     "86c5e9c9382cdcc5948704fdfe60f2aa164a719746931219a42736ecd9cefbd3"),
]
CJK_FILES = [
    ("ofl/notosanssc/NotoSansSC%5Bwght%5D.ttf", "tools/.cache/NotoSansSC-VF.ttf",
     "a3041811a78c361b1de50f953c805e0244951c21c5bd412f7232ef0d899af0da"),
    ("ofl/notosanssc/OFL.txt", "assets/fonts/OFL-NotoSansSC.txt",
     "1c05c68c34f9708415aada51f17e1b0092d2cea709bf4a94cd38114f9e73d7d9"),
]

GSAP_NOTICE = """GSAP {version} (gsap.min.js, Observer.min.js)
Source: {url}

GSAP is not open-source software. It is distributed under GreenSock's
"Standard 'no charge' license" (the npm package declares:
"Standard 'no charge' license: https://gsap.com/standard-license.").
The package README states: "Copyright (c) 2008-2026, GreenSock. All rights
reserved." The file headers say: "Subject to the terms at
https://gsap.com/standard-license."

The licence text is published only on that web page and may be revised
there. Read it before you deploy. As published at the time this scaffold was
written (effective 30 April 2025, Copyright 2025 Webflow), it grants a
non-exclusive, worldwide licence to use GSAP on any website, web application
or digital interface ("Permitted Uses"), and forbids using it in visual,
no-code animation builders that compete with Webflow, reverse engineering it
to build such products, and removing its proprietary notices.
"""


def say(msg):
    print(msg, flush=True)


def get(urls):
    """Return the bytes of the first URL that answers."""
    last = None
    for url in urls:
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=120) as r:
                return r.read()
        except Exception as exc:  # network errors: try the next mirror
            last = exc
            say(f"    could not fetch {url}: {exc}")
    raise SystemExit(f"error: all sources failed ({last})")


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def present(dest, digest, force):
    p = ROOT / dest
    return (not force) and p.exists() and sha256(p.read_bytes()) == digest


def write(dest, data, digest):
    got = sha256(data)
    if got != digest:
        raise SystemExit(f"error: SHA-256 mismatch for {dest}\n  expected {digest}\n  got      {got}\nNothing was written.")
    p = ROOT / dest
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(data)
    say(f"  ok  {dest} ({len(data) / 1024:.0f} KB)")


def from_tarball(url, check, members, force, label):
    if all(present(d, h, force) for _, d, h in members):
        say(f"  skip {label}: already present")
        return
    say(f"  get {label}: {url}")
    blob = get([url])
    algo, expected = check
    if algo == "sha512":
        got = base64.b64encode(hashlib.sha512(blob).digest()).decode()
    else:
        got = sha256(blob)
    if got != expected:
        raise SystemExit(f"error: {algo} mismatch for {url}\n  expected {expected}\n  got      {got}")
    with tarfile.open(fileobj=io.BytesIO(blob), mode="r:gz") as tar:
        for member, dest, digest in members:
            f = tar.extractfile(member)
            if f is None:
                raise SystemExit(f"error: {member} not found in {url}")
            write(dest, f.read(), digest)


def from_urls(bases, files, force, label):
    for path, dest, digest in files:
        if present(dest, digest, force):
            say(f"  skip {dest}: already present")
            continue
        say(f"  get {label}: {path}")
        write(dest, get([b + path for b in bases]), digest)


def write_gsap_notice(force):
    dest = ROOT / "vendor" / "GSAP-LICENSE.txt"
    if dest.exists() and not force:
        return
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_text(GSAP_NOTICE.format(version=GSAP_VERSION, url=GSAP_TGZ), encoding="utf-8")
    say("  ok  vendor/GSAP-LICENSE.txt")


def build_cjk():
    try:
        import fontTools  # noqa: F401
        import brotli  # noqa: F401
    except ImportError:
        if (ROOT / "assets" / "fonts" / "NotoSansSC-700-subset.woff2").exists():
            say("\nCJK heading subset left as it is (fontTools and brotli are not installed).")
            say("Rebuild it after changing Chinese copy: pip install fonttools brotli,")
            say("then python tools/build-cjk-subset.py")
            return
        say("\nCJK heading font not built: fontTools and brotli are not installed.")
        say("  pip install fonttools brotli")
        say("  python tools/build-cjk-subset.py")
        say("Until then Chinese headings fall back to the system sans and the")
        say("browser logs a 404 for NotoSansSC-700-subset.woff2 on ?lang=zh.")
        return
    say("\nBuilding the CJK heading subset")
    subprocess.run([sys.executable, str(ROOT / "tools" / "build-cjk-subset.py")], check=True)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--no-cjk", action="store_true", help="skip the Noto Sans SC source font and the subset build")
    ap.add_argument("--force", action="store_true", help="download again even if the files are present")
    args = ap.parse_args()

    say(f"GSAP {GSAP_VERSION}")
    from_tarball(GSAP_TGZ, ("sha512", GSAP_TGZ_SHA512), GSAP_FILES, args.force, "gsap")
    write_gsap_notice(args.force)

    say(f"IBM Plex Sans {PLEX_VERSION}")
    from_tarball(PLEX_TGZ, ("sha512", PLEX_TGZ_SHA512), PLEX_FILES, args.force, "ibm plex sans")

    say(f"Pixelify Sans, Silkscreen @ google/fonts {GOOGLE_FONTS_COMMIT[:7]}")
    from_urls([GOOGLE_FONTS_RAW, GOOGLE_FONTS_CDN], PIXEL_FILES, args.force, "pixel fonts")

    if not args.no_cjk:
        say(f"Noto Sans SC @ google/fonts {GOOGLE_FONTS_COMMIT[:7]}")
        from_urls([GOOGLE_FONTS_RAW, GOOGLE_FONTS_CDN], CJK_FILES, args.force, "noto sans sc")
        build_cjk()

    say("\nDone. Commit vendor/ and assets/fonts/ with the site (the Pages")
    say("workflow publishes what is in the repository).")


if __name__ == "__main__":
    main()
