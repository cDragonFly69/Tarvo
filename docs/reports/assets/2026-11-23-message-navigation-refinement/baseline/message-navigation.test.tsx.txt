import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initialState, StoreContext, type Message } from "@/state/store";
import { messageNavigationEntries, MessageNavigation } from "./message-navigation";
import { loadThroughMessage } from "@/lib/focus-message";

const message = (id: string, role: "user" | "bot", text: string, extra: Partial<Message> = {}): Message => ({ id, role, text, kind: "text", at: 1, ...extra });
const messages = [message("u1", "user", "核对登录状态"), message("b1", "bot", "已检查账号与额度"),
  message("u2", "user", "继续完善界面"), message("b2", "bot", "正在处理浅色和深色布局")];
let root: Root, container: HTMLDivElement;
const dispatch = vi.fn(), bookmarksChange = vi.fn();
const refresh = async () => {};
const scrollRef = createRef<HTMLDivElement>();
const buttons = () => [...container.querySelectorAll<HTMLButtonElement>("[data-message-tick]")];
const card = () => document.querySelector<HTMLElement>('[aria-label="消息预览"]');
const click = async (element: HTMLElement) => act(async () => element.click());
async function render(bookmarks: string[] = [], rows = messages, thread = "one", hasMore = false) {
  await act(async () => root.render(<StoreContext.Provider value={{ state: initialState, dispatch, flushBotPatches: async () => null, refreshInstances: refresh, refreshModels: refresh }}>
    <MessageNavigation key={thread} threadId={thread} messages={rows} scrollRef={scrollRef} bookmarks={bookmarks} onBookmarksChange={bookmarksChange} hasMore={hasMore} />
  </StoreContext.Provider>));
}
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
  dispatch.mockClear(); bookmarksChange.mockClear();
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe("message navigation", () => {
  it("derives one tick per saved human prompt and uses that turn's response", () => {
    const result = messageNavigationEntries([...messages, message("tool", "bot", "内部过程", { kind: "activity" }),
      message("optimistic-a", "user", "尚未保存"), message("reaction", "user", "赞", { reaction: "👍" })]);
    expect(result.entries).toEqual([{ id: "u1", title: "核对登录状态", preview: "已检查账号与额度" },
      { id: "u2", title: "继续完善界面", preview: "正在处理浅色和深色布局" }]);
    expect(result.owners.get("b2")).toBe("u2");
  });
  it("skips internal notifications when choosing a turn preview", () => {
    const result = messageNavigationEntries([message("u", "user", "检查工作"),
      message("internal", "bot", "<SYSTEM_MESSAGE>内部通知</SYSTEM_MESSAGE>"),
      message("answer", "bot", "检查完成")]);
    expect(result.entries[0]?.preview).toBe("检查完成");
  });
  it("loads older pages in chronological order and preserves the transcript generation", async () => {
    const middle = message("middle", "user", "中间消息");
    const oldest = message("oldest", "user", "原消息");
    const fetch = vi.fn()
      .mockResolvedValueOnce(Response.json({ messages: [middle], hasMore: true }))
      .mockResolvedValueOnce(Response.json({ messages: [oldest], hasMore: false }));
    vi.stubGlobal("fetch", fetch);
    await expect(loadThroughMessage({ threadId: "one", messages, hasMore: true }, "oldest", 7, dispatch)).resolves.toBe(true);
    expect(fetch.mock.calls.map(call => call[0])).toEqual([
      "/api/threads/one/messages?limit=200&before=u1", "/api/threads/one/messages?limit=200&before=middle",
    ]);
    expect(dispatch).toHaveBeenCalledWith({ type: "olderMessages", threadId: "one", generation: 7,
      messages: [oldest, middle], hasMore: false });
  });
  it("rejects a repeating history cursor without publishing duplicated messages", async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ messages: [messages[0]], hasMore: true }));
    vi.stubGlobal("fetch", fetch);
    await expect(loadThroughMessage({ threadId: "one", messages, hasMore: true }, "missing", 0, dispatch))
      .rejects.toThrow("分页游标重复");
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(dispatch).not.toHaveBeenCalled();
  });
  it("cancels history loading before requesting the next page or publishing results", async () => {
    const controller = new AbortController();
    const fetch = vi.fn().mockImplementation(async () => {
      controller.abort();
      return Response.json({ messages: [message("older", "user", "较早消息")], hasMore: true });
    });
    vi.stubGlobal("fetch", fetch);
    await expect(loadThroughMessage({ threadId: "one", messages, hasMore: true }, "missing", 0, dispatch, controller.signal))
      .rejects.toMatchObject({ name: "AbortError" });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0]![1].signal).toBe(controller.signal);
    expect(dispatch).not.toHaveBeenCalled();
  });
  it("aborts the previous conversation's pending bookmark load on switch", async () => {
    let resolvePage!: (response: Response) => void;
    const fetch = vi.fn().mockReturnValue(new Promise<Response>(resolve => { resolvePage = resolve; }));
    vi.stubGlobal("fetch", fetch);
    await render(["older"], messages, "one", true);
    await click(container.querySelector('[aria-label="只看书签"]')!);
    await click(buttons()[0]!);
    const signal = fetch.mock.calls[0]![1].signal as AbortSignal;
    expect(signal.aborted).toBe(false);
    await render([], [message("other", "user", "另一会话")], "two");
    expect(signal.aborted).toBe(true);
    await act(async () => resolvePage(Response.json({ messages: [message("older", "user", "旧消息")], hasMore: false })));
    expect(dispatch).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });
  it("opens a portaled preview, bookmarks the message, and jumps through the existing focus action", async () => {
    await render();
    await act(async () => buttons()[0]!.focus());
    expect(card()?.parentElement).toBe(document.body);
    expect(card()?.textContent).toContain("已检查账号与额度");
    await click(card()!.querySelector<HTMLButtonElement>('[aria-label="添加书签"]')!);
    expect(bookmarksChange).toHaveBeenCalledWith(["u1"]);
    await click(buttons()[0]!);
    expect(dispatch).toHaveBeenCalledWith({ type: "focusMessage", threadId: "one", messageId: "u1" });
    expect(card()).toBeNull();
  });
  it("supports arrow navigation, entering the preview and Escape returning focus", async () => {
    await render();
    await act(async () => buttons()[0]!.focus());
    await act(async () => buttons()[0]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })));
    expect(document.activeElement).toBe(buttons()[1]);
    expect(card()?.textContent).toContain("正在处理浅色和深色布局");
    await act(async () => buttons()[1]!.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true })));
    expect(card()?.contains(document.activeElement)).toBe(true);
    await act(async () => document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })));
    expect(document.activeElement).toBe(buttons()[1]); expect(card()).toBeNull();
  });
  it("shows saved bookmarks including older unloaded IDs and clears preview/filter on conversation change", async () => {
    await render(["earlier", "u2"]);
    await click(container.querySelector('[aria-label="只看书签"]')!);
    expect(buttons().map(button => button.dataset.messageTick)).toEqual(["earlier", "u2"]);
    await act(async () => buttons()[0]!.focus());
    await click(card()!.querySelector<HTMLButtonElement>('[aria-label="取消书签"]')!);
    expect(bookmarksChange).toHaveBeenCalledWith(["u2"]);
    await render([], [message("other", "user", "另一会话")], "two");
    expect(card()).toBeNull();
    expect(container.querySelector('[aria-label="只看书签"]')!.getAttribute("aria-pressed")).toBe("false");
    expect(buttons().map(button => button.dataset.messageTick)).toEqual(["other"]);
  });
  it("reports an unavailable saved message and leaves the existing chat focus intact", async () => {
    await render(["missing"]);
    await click(container.querySelector('[aria-label="只看书签"]')!);
    await click(buttons()[0]!);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("原消息已不可用");
    expect(dispatch).not.toHaveBeenCalled();
  });
  it("keeps keyboard focus usable after removing filtered bookmarks", async () => {
    await render(["u1", "u2"]);
    await click(container.querySelector('[aria-label="只看书签"]')!);
    await act(async () => buttons()[0]!.focus());
    let remove = card()!.querySelector<HTMLButtonElement>('[aria-label="取消书签"]')!;
    await act(async () => remove.focus());
    await click(remove);
    await render(["u2"]);
    expect(document.activeElement).toBe(buttons()[0]);
    expect(card()?.textContent).toContain("继续完善界面");
    remove = card()!.querySelector<HTMLButtonElement>('[aria-label="取消书签"]')!;
    await act(async () => remove.focus());
    await click(remove);
    await render([]);
    expect(document.activeElement).toBe(container.querySelector('[aria-label="只看书签"]'));
    expect(card()).toBeNull();
  });
  it("renders no rail for an empty conversation", async () => {
    await render([], []);
    expect(container.querySelector("nav")).toBeNull();
  });
});
