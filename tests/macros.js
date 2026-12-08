// Macros that use haxe.Timer, in the compiler in node (web/haxe.js). Mentioning haxe.Timer
// loads eval's sys.thread.Thread, which makes an event loop on libuv as it loads; the
// compiler here has stand-ins for libuv (stubs.js) that make the loop's handles and never
// run them. As a native Haxe does: stamp() gives the time, and a timer made in a macro is
// accepted and never fires. One compiler per case (node tests/macros.js runs them all).
//     node tests/macros.js [case]
var fs = require("fs"), path = require("path"), child = require("child_process");
var CASES = {
  "an app that uses haxe.Timer (no macro)": {
    main: "class Main { static function main() { var t = new haxe.Timer(100); t.run = function() trace(haxe.Timer.stamp()); haxe.Timer.delay(function() t.stop(), 500); } }",
    expect: /Timer/ },
  "a macro calls haxe.Timer.stamp()": {
    macro: "var t = haxe.Timer.stamp(); if (!(t > 1e9)) throw 'stamp: ' + t; return macro 'stamp ok';", expect: /stamp ok/ },
  "a macro calls haxe.Timer.delay()": {
    macro: "haxe.Timer.delay(function() throw 'the delayed call ran', 0); return macro 'delay ok';", expect: /delay ok/ },
  "a macro makes a haxe.Timer": {
    macro: "var t = new haxe.Timer(1); t.run = function() throw 'the timer ran'; return macro 'timer ok';", expect: /timer ok/ },
  "a macro makes and stops a haxe.Timer": {
    macro: "var t = new haxe.Timer(1); t.run = function() throw 'the timer ran'; t.stop(); return macro 'stop ok';", expect: /stop ok/ },
  "a macro asks for its thread and event loop": {
    macro: "var e = sys.thread.Thread.current().events; e.run(function() {}); return macro 'thread ok';", expect: /thread ok/ },
};
function one(name) {
  var c = CASES[name], web = path.join(__dirname, "..", "web");
  var files = [{ name: "/static/Main.hx", content: c.main || "class Main { static function main() trace(M.get()); }" }];
  if (c.macro) files.push({ name: "/static/M.hx", content: "class M { public static macro function get() { " + c.macro + " } }" });
  globalThis.jsoo_fs_tmp = files;
  var stdDir = path.join(web, "std") + "/";
  globalThis.HX_STD = { manifest: JSON.parse(fs.readFileSync(stdDir + "manifest.json", "utf8")),
    read: function (p) { try { return fs.readFileSync(stdDir + p, "latin1"); } catch (e) { return null; } } };
  var fake = { argv: ["node", "haxe", "--wait", "stdio"], env: { HAXE_STD_PATH: "/haxe/std", HAXE_RESIDENT: "1" },
    cwd: function () { return "/static"; }, exit: function (code) { throw { hx_exit: code }; } };
  Object.defineProperty(globalThis, "process", { value: fake, configurable: true, writable: true });
  try { require(path.join(web, "haxe.js")); } catch (e) { if (e.hx_exit === undefined) throw e; }
  // twice: the second build finds the macro's classes (and their event loop) already loaded
  var said = [];
  for (var i = 0; i < 2; i++) {
    var out = globalThis.hx_request(["-cp /static", "--main Main", "--js /static/out.js"].join("\n"));
    var failed = out.split("\n").some(function (l) { return l === "\x02"; }), js = "";
    try { js = globalThis.hx_read_file("/static/out.js"); } catch (e) {}
    if (failed || !c.expect.test(js)) said.push("build " + (i + 1) + ": " + (out.replace(/[\x01\x02]/g, "").trim() || "built, without what was expected in its output"));
    globalThis.hx_write_file("/static/Main.hx", files[0].content + "\n// again");
  }
  console.log((said.length ? "FAIL " : "ok   ") + name + (said.length ? "\n     " + said.join("\n     ") : ""));
  return said.length === 0;
}
if (process.argv[2]) process.exitCode = one(process.argv[2]) ? 0 : 1;
else {
  var bad = 0;
  for (var name in CASES) {
    var r = child.spawnSync(process.execPath, [__filename, name], { encoding: "utf8" });
    process.stdout.write(r.stdout + (r.status && !/^(ok|FAIL)/.test(r.stdout) ? "FAIL " + name + "\n     " + r.stderr.trim().split("\n").slice(0, 3).join("\n     ") + "\n" : ""));
    if (r.status) bad++;
  }
  console.log(bad ? bad + " failed" : "all ok");
  process.exitCode = bad ? 1 : 0;
}
