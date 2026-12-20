package main

import (
	"embed"
	webview "github.com/jchv/go-webview2"
	"io/fs"
	"log"
	"net"
	"net/http"
)

//go:embed dist
var files embed.FS

func main() {
	root, err := fs.Sub(files, "dist")
	if err != nil {
		log.Fatal(err)
	}
	listener, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		log.Fatal(err)
	}
	defer listener.Close()
	address := listener.Addr().String()
	static := http.FileServer(http.FS(root))
	go http.Serve(listener, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Host != address {
			http.Error(w, "Invalid host", 403)
			return
		}
		static.ServeHTTP(w, r)
	}))
	window := webview.NewWithOptions(webview.WebViewOptions{WindowOptions: webview.WindowOptions{IconId: 1}})
	if window == nil {
		log.Fatal("WebView2 runtime required")
	}
	defer window.Destroy()
	window.SetTitle("Studio Player Pro")
	window.SetSize(1320, 900, webview.HintNone)
	window.Init("document.addEventListener('DOMContentLoaded',()=>document.querySelector('nav a')?.remove())")
	window.Navigate("http://" + address)
	window.Run()
}
