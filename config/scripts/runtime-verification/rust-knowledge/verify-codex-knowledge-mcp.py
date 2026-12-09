#!/usr/bin/env python3
"""macOS offline acceptance of Tavro knowledge tools through the actual Codex app-server.

Run: python3 verify-codex-knowledge-mcp.py --codex /absolute/path/to/codex --runtime /absolute/path/to/tavro-rust
Uses a disposable HOME/CODEX_HOME, synthetic SQLite, no model turn, and a mandatory OS network deny.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import select
import shutil
import signal
import subprocess
import tempfile
import time

class Rpc:
    def __init__(self, proc):
        self.proc, self.count, self.pending = proc, 0, b""
    def send(self, method, params, has_reply=True):
        self.count += 1
        msg = {"jsonrpc": "2.0", "method": method, "params": params}
        if has_reply:
            msg["id"] = self.count
        self.proc.stdin.write((json.dumps(msg)+"\n").encode())
        self.proc.stdin.flush()
        if not has_reply:
            return
        deadline = time.monotonic() + 18
        while True:
            if b"\n" not in self.pending:
                wait = deadline-time.monotonic()
                if wait <= 0 or not select.select([self.proc.stdout], [], [], wait)[0]:
                    raise TimeoutError(method)
                data = os.read(self.proc.stdout.fileno(), 65536)
                if not data:
                    raise RuntimeError(f"{method}: app-server closed output")
                self.pending += data
                if len(self.pending) > 2_000_000:
                    raise RuntimeError("unexpectedly large app-server frame")
                continue
            line, self.pending = self.pending.split(b"\n", 1)
            response = json.loads(line)
            if response.get("id") != self.count or "method" in response:
                continue
            if "error" in response:
                raise RuntimeError(f"{method}: {response['error']}")
            return response["result"]

def check(condition, why):
    if not condition:
        raise RuntimeError(why)

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--runtime", required=True, type=Path)
    parser.add_argument("--codex", required=True, type=Path)
    args = parser.parse_args()
    rust, codex = args.runtime.resolve(strict=True), args.codex.resolve(strict=True)
    wall = "/usr/bin/sandbox-exec"
    check(os.path.isfile(wall), "requires macOS sandbox-exec; refusing to run without a network deny")
    safe = [wall, "-p", "(version 1)(allow default)(deny network*)"]
    with tempfile.TemporaryDirectory(prefix="tavro-mcp-codex-") as tmp:
        t = Path(tmp).resolve()
        home, codex_home, project = (t/n for n in ["home", "codex", "project"])
        for name in (home, codex_home, project, t/"tmp"):
            name.mkdir(mode=0o700)
        node = shutil.which("node")
        env = {"HOME": str(home), "CODEX_HOME": str(codex_home), "TMPDIR":str(t/"tmp"),"PATH":os.pathsep.join([str(codex.parent),str(Path(node).parent) if node else "/usr/bin","/usr/bin","/bin"]), "LANG":"en_US.UTF-8"}
        db=t/"synthetic.sqlite"
        body, card_id, marker = "合成知识🦐：固定正文。","codex_mcp_probe","tavro-smoke-fixture"
        seed={"jsonrpc":"2.0","id":1,"method":"knowledge.save","params":{"id":card_id,"expectedRevision":0,"title":marker,"body":body}}
        result=subprocess.run(safe+[str(rust),"serve","--database",str(db)],input=json.dumps(seed)+"\n",encoding="utf-8",capture_output=True,timeout=10,env=env,cwd=project,check=True)
        check("result" in json.loads(result.stdout),"isolated database seed rejected")
        conf = ('cli_auth_credentials_store = "file"\nmcp_oauth_credentials_store = "file"\n'
                '[analytics]\nenabled = false\n[features]\nplugins = false\nhooks = false\n'
                '[mcp_servers.tavro_knowledge]\ncommand = '+json.dumps(str(rust))+
                '\nargs = '+json.dumps(["mcp","--database",str(db)])+'\n')
        (codex_home/"config.toml").write_text(conf,encoding="utf-8")
        version=subprocess.run(safe+[str(codex),"--version"],env=env,cwd=project,capture_output=True,text=True,timeout=8,check=True).stdout.strip()
        with (t/"app-server.log").open("w+b") as logs:
            app=subprocess.Popen(safe+[str(codex),"app-server","--listen","stdio://"],cwd=project,env=env,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=logs,start_new_session=True)
            rpc=Rpc(app)
            try:
                rpc.send("initialize",{"clientInfo":{"name":"tavro_codex_mcp_smoke","version":"1"},"capabilities":{"experimentalApi":True}})
                rpc.send("initialized",{},False)
                session=rpc.send("thread/start",{"cwd":str(project),"ephemeral":True,"approvalPolicy":"never","sandbox":"read-only"})
                thread=session["thread"]["id"]
                def call(tool, payload):
                    return rpc.send("mcpServer/tool/call",{"server":"tavro_knowledge","threadId":thread,"tool":tool,"arguments":payload})
                def content(reply):
                    check(not reply.get("isError",False),str(reply))
                    return json.loads(next(x["text"] for x in reply["content"] if x.get("type")=="text"))
                search=content(call("tavro_knowledge_search",{"query":marker}))
                match=search["cards"]
                check(len(match)==1 and match[0]["id"]==card_id and match[0]["revision"]==1,"search returned wrong fixture")
                page=content(call("tavro_knowledge_read",{"id":match[0]["id"],"expectedRevision":match[0]["revision"],"limit":5}))
                check(page["referenceOnly"] and page["nextOffset"]==5,"bad page metadata")
                page2=content(call("tavro_knowledge_read",{"id":card_id,"expectedRevision":1,"offset":page["nextOffset"]}))
                check(page["text"]+page2["text"]==body and page2["nextOffset"] is None,"body/revision pagination mismatch")
                stale=call("tavro_knowledge_read",{"id":card_id,"expectedRevision":2})
                check(stale.get("isError") is True and "revision changed" in str(stale).lower(),"mismatched revision accepted")
                print(json.dumps({"passed":True,"client":version,"transport":"Codex app-server to Tavro MCP via stdio","modelTurns":0,"network":"OS-denied","searchMatches":1,"revision":1,"verifiedPages":2,"staleRevisionRejected":True,"rustSha256":hashlib.sha256(rust.read_bytes()).hexdigest()}))
            finally:
                app.stdin.close()
                try:
                    app.wait(timeout=3)
                except subprocess.TimeoutExpired:
                    try:
                        os.killpg(app.pid, signal.SIGTERM)
                        app.wait(timeout=2)
                    except (ProcessLookupError,subprocess.TimeoutExpired):
                        if app.poll() is None:
                            os.killpg(app.pid, signal.SIGKILL)
                            app.wait()
                app.stdout.close()
if __name__ == "__main__":
    main()
