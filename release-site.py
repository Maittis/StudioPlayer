"""Stage a portable website for a repository subpath, plus Vercel Build Output."""
from pathlib import Path
from zipfile import ZipFile, ZIP_DEFLATED

site = Path("dist")
with ZipFile("build/StudioPlayer-Site.zip", "w", ZIP_DEFLATED) as public, ZipFile(
    "build/StudioPlayer-Vercel.zip", "w", ZIP_DEFLATED
) as vercel:
    vercel.write(".vercel/output/config.json")
    public.writestr(".nojekyll", "")
    for path in sorted(site.rglob("*")):
        if path.is_file():
            relative = path.relative_to(site).as_posix()
            vercel.write(path, ".vercel/output/static/" + relative)
            if relative == "index.html":
                body = path.read_text().replace('"/assets/', '"./assets/').replace(
                    '"/downloads/"', '"./downloads/"'
                )
                public.writestr(relative, body)
            else:
                public.write(path, relative)
