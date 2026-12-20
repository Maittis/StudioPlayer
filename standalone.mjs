import fs from "node:fs";
let html = fs
  .readFileSync("dist/index.html", "utf8")
  .replaceAll(/\/assets\/studio-icon\.(png|svg)/g, (url, ext) => {
    const type = ext === "svg" ? "svg+xml" : "png";
    return (
      "data:image/" +
      type +
      ";base64," +
      fs.readFileSync("dist" + url, "base64")
    );
  })
  .replace(
    /<script[^>]*src="([^"]+)"[^>]*><\/script>/,
    (_, url) =>
      '<script type="module">' +
      fs
        .readFileSync("dist" + url, "utf8")
        .replaceAll("</script>", "<\\/script>") +
      "</script>",
  )
  .replace(
    /<link[^>]*href="([^"]+.css)"[^>]*>/,
    (_, url) =>
      "<style>" +
      fs.readFileSync("dist" + url, "utf8") +
      "nav a{display:none}</style>",
  );
fs.writeFileSync("build/StudioPlayer.html", html);
fs.writeFileSync(
  "build/StudioPlayer-Mastering-Plugins.html",
  html.replace("<body>", "<body data-open-rack>"),
);
fs.writeFileSync(
  "build/StudioPlayer-Pro-Mastering.html",
  html.replace("<body>", "<body data-open-finishing>"),
);
fs.copyFileSync(
  "build/StudioPlayer-Mastering-Plugins.html",
  "build/StudioPlayer-Presets.html",
);
fs.writeFileSync(
  "build/StudioPlayer-Adaptive.html",
  html.replace("<body>", "<body data-open-profiles>"),
);
fs.writeFileSync(
  "build/StudioPlayer-Professional.html",
  html.replace("<body>", "<body data-professional>"),
);
