# The same request shape as OpenAI and OpenRouter: multipart, with "file" and "model"
import http.server, email, json, io, wave
import numpy as np
from faster_whisper import WhisperModel
m = WhisperModel("base.en", device="cpu", compute_type="int8")
print("ready", flush=True)
class H(http.server.BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def do_POST(self):
        if self.headers.get("content-length"): body = self.rfile.read(int(self.headers["content-length"]))
        else:
            body = b""
            while True:
                n = int(self.rfile.readline().strip() or b"0", 16); d = self.rfile.read(n); self.rfile.readline()
                if not n: break
                body += d
        msg = email.message_from_bytes(b"content-type: " + self.headers["content-type"].encode() + b"\r\n\r\n" + body)
        parts = {p.get_param("name", header="content-disposition"): p.get_payload(decode=True) for p in msg.get_payload()}
        print("fields", {k: len(v) for k, v in parts.items()}, self.path, flush=True)
        text = " ".join(s.text for s in m.transcribe(np.frombuffer(wave.open(io.BytesIO(parts["file"])).readframes(10**9), np.int16).astype(np.float32) / 32768)[0])
        out = json.dumps({"text": text}).encode()
        self.send_response(200); self.send_header("content-type", "application/json"); self.send_header("content-length", str(len(out))); self.end_headers(); self.wfile.write(out)
http.server.HTTPServer(("0.0.0.0", 8000), H).serve_forever()
