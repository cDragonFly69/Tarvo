import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { URL as NodeURL } from "node:url";
import type { NativeSnapshot } from "../shared/native-snapshot";
import type { ComposerWorkspace } from "../shared/composer-workspace";

const fixture = vi.hoisted(() => ({ snapshot: undefined as NativeSnapshot | undefined, refresh: vi.fn(async () => {}),
  command: vi.fn(), choose: vi.fn(), dispatch: vi.fn() }));
vi.mock("./api", () => ({ useDesktopSnapshot: () => ({ snapshot: fixture.snapshot, refresh: fixture.refresh }), command: fixture.command }));
vi.mock("@/state/store", () => ({ useStore: () => ({ dispatch: fixture.dispatch }) }));
vi.mock("./project-workspace", () => ({ ProjectWorkspaceControl: () => null }));
import { ComposerWorkspaceToolbar } from "./composer-workspace";

let root: Root, container: HTMLDivElement;
const workspace = (channelID: string, path = "/projects/alpha"): ComposerWorkspace => ({ channelID, employeeID: "employee", employeeName: "工程师", path, frozen: false, revision: "a".repeat(64) });
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true); vi.clearAllMocks();
  fixture.command.mockReset(); fixture.command.mockImplementation(async (_method: string, params: { channelID: string }) => workspace(params.channelID));
  fixture.choose.mockReset(); fixture.choose.mockResolvedValue(null); fixture.refresh.mockResolvedValue();
  fixture.snapshot = { authority: "workspace", assistant: { settings: null }, employees: [], channels: [], state: { projects: [], runs: [] } } as unknown as NativeSnapshot;
  Object.defineProperty(window, "dravionDesktop", { configurable: true, value: { chooseDirectory: fixture.choose } });
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); Reflect.deleteProperty(window, "dravionDesktop"); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
const draw = async (threadID = "dm:employee") => act(async () => root.render(<ComposerWorkspaceToolbar threadID={threadID}><button data-translation>译</button></ComposerWorkspaceToolbar>));
const folder = () => container.querySelector<HTMLButtonElement>("[data-project-directory]")!;

it.each(["dm:employee", "assistant:personal", "ch-side"])("renders a real folder and the one translation control for %s", async threadID => {
  await draw(threadID);
  expect(folder().textContent).toBe("alpha"); expect(folder().title).toContain("执行员工：工程师");
  expect(container.querySelectorAll("[data-translation]")).toHaveLength(1);
  expect(container.querySelector('[role="toolbar"]')?.textContent).toBe("此计算机alpha译");
  await act(async () => container.querySelector<HTMLButtonElement>('[aria-label="此计算机：打开电脑与文件"]')!.click());
  expect(fixture.dispatch).toHaveBeenCalledExactlyOnceWith({ type: "toggleComputer", open: true });
});
it("saves with the authoritative employee and revision, then displays the saved canonical folder", async () => {
  await draw(); fixture.choose.mockResolvedValue("/projects/link");
  fixture.command.mockResolvedValue(workspace("dm:employee", "/projects/canonical"));
  await act(async () => folder().click());
  expect(fixture.command).toHaveBeenLastCalledWith("composer.workspace.save", { channelID: "dm:employee", employeeID: "employee", revision: "a".repeat(64), path: "/projects/link" });
  expect(folder().textContent).toBe("canonical"); expect(fixture.refresh).toHaveBeenCalledOnce();
});
it("does not save after cancellation, switch, unmount or duplicate selection", async () => {
  await draw(); await act(async () => folder().click()); expect(fixture.command).toHaveBeenCalledTimes(1);
  let finish!: (path: string) => void; fixture.choose.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  await act(async () => { folder().click(); folder().click(); }); expect(fixture.choose).toHaveBeenCalledTimes(2);
  await draw("dm:other"); await act(async () => finish("/projects/late"));
  expect(fixture.command.mock.calls.filter(([method]) => method.endsWith("save"))).toHaveLength(0);
  expect(container.querySelector("[data-composer-workspace]")?.getAttribute("data-composer-workspace")).toBe("dm:other");
});
it("rejects an in-flight picker after the same conversation's binding refreshes", async () => {
  let finish!: (path: string) => void; fixture.choose.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  await draw(); await act(async () => folder().click());
  fixture.snapshot!.assistant.settings = { employeeID: "changed" }; await draw();
  await act(async () => finish("/projects/late"));
  expect(fixture.command.mock.calls.filter(([method]) => method.endsWith("save"))).toHaveLength(0);
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("已变化");
});
it("keeps the original folder visible on save failure and exposes reload", async () => {
  await draw(); fixture.choose.mockResolvedValue("/projects/new"); fixture.command.mockRejectedValue(new Error("工作目录已变化"));
  await act(async () => folder().click()); expect(folder().textContent).toBe("alpha");
  expect(container.querySelector('[role="alert"]')?.textContent).toContain("工作目录已变化");
  expect(container.querySelector('[role="alert"] button')?.textContent).toBe("重新读取");
});
it("discards a late save response after a newer host snapshot has arrived", async () => {
  await draw(); fixture.choose.mockResolvedValue("/projects/first");
  let finish!: (value: ComposerWorkspace) => void;
  fixture.command.mockImplementation(async (method: string, params: { channelID: string }) => method.endsWith("save")
    ? new Promise<ComposerWorkspace>(resolve => { finish = resolve; }) : workspace(params.channelID, "/projects/latest"));
  await act(async () => folder().click());
  fixture.snapshot!.assistant.settings = { employeeID: "changed" }; await draw();
  expect(folder().textContent).toBe("latest");
  await act(async () => finish(workspace("dm:employee", "/projects/first")));
  expect(folder().textContent).toBe("latest");
});
it("shows frozen task paths without an editable directory action", async () => {
  fixture.command.mockResolvedValue({ ...workspace("task:old", "/projects/frozen"), frozen: true });
  await draw("task:old"); expect(folder().textContent).toBe("frozen"); expect(folder().disabled).toBe(true);
  expect(folder().title).toContain("保留创建时的目录");
});
it("rejects malformed host responses instead of enabling a fake folder binding", async () => {
  fixture.command.mockResolvedValue({ ...workspace("dm:employee"), revision: "invalid", path: "/fake" });
  await draw(); expect(folder()).toBeNull();
  expect(container.querySelector('[role="alert"]')).not.toBeNull();
  expect(container.querySelector<HTMLButtonElement>('.dv-composer-workspace > button')?.disabled).toBe(true);
});
it("mounts translation only once above the composer and retains lower access, model and send controls", () => {
  const source = readFileSync(new NodeURL("../../../third_party/openmausbot-ui/src/components/Composer.tsx", import.meta.url), "utf8");
  expect(source.match(/<ComposerTranslation\b/g)).toHaveLength(1);
  expect(source.indexOf("<ComposerWorkspaceToolbar")).toBeLessThan(source.indexOf('<div ref={shellRef}'));
  expect(source).toContain("<ApprovalChip"); expect(source).toContain("{modelControls}"); expect(source).toContain("<ComposerSendButton");
});
