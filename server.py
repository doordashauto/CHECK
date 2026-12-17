import http.server
import os
import socketserver

PORT = int(os.environ.get("PORT", 8080))
FILE_NAME = "chatbot-catalog.html"


class Handler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path in ("/", ""):
            self.path = f"/{FILE_NAME}"
        return super().do_GET()


with socketserver.TCPServer(("", PORT), Handler) as httpd:
    httpd.serve_forever()
