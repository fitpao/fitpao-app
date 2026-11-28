"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ChevronRight, Crown, FileText, ImagePlus, Send } from "lucide-react";
import { createClient } from "@/lib/supabase/client";
import { compressImage, signedUrl, uploadToBucket } from "@/lib/upload";
import { formatThaiDate, formatTime, toLocalISODate } from "@/lib/dates";
import { splitLinks } from "@/lib/format";
import type { Message } from "@/types/db";

/**
 * แชท real-time: ส่งข้อความด้วย insert ตรงเข้า Supabase (RLS เช็คว่าเป็นสมาชิกห้อง)
 * แล้วรับข้อความใหม่ผ่าน Realtime postgres_changes ที่กรองด้วย relationship_id
 */
export function ChatWindow({
  relationshipId,
  table = "messages",
  meId,
  otherName,
  initialMessages,
  initialImageUrls,
  viewer,
  fill = false,
}: {
  /** fill the parent (full-screen chat) instead of a fixed-height card */
  fill?: boolean;
  /** where attachment cards link to: the client's report page, or the coach's report tab for this client */
  viewer?: { role: "client" } | { role: "trainer"; clientId: string };
  /** the thread's id: a coaching relationship (messages), or a thread at the gym (gym_messages, README 6.45) */
  relationshipId: string;
  table?: "messages" | "gym_messages";
  meId: string;
  otherName: string;
  initialMessages: Message[];
  initialImageUrls: Record<string, string>;
}) {
  const supabase = useMemo(() => createClient(), []);
  // the column that names the thread in each table
  const col = table === "gym_messages" ? "thread_id" : "relationship_id";
  const [messages, setMessages] = useState<Message[]>(initialMessages);
  const [imageUrls, setImageUrls] = useState(initialImageUrls);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const signedPaths = useRef(new Set(Object.keys(initialImageUrls)));

  const upsert = useCallback((m: Message) => {
    setMessages((prev) => {
      const i = prev.findIndex((x) => x.id === m.id);
      if (i >= 0) {
        const next = [...prev];
        next[i] = m;
        return next;
      }
      return [...prev, m].sort((a, b) => a.created_at.localeCompare(b.created_at));
    });
    const path = m.image_path;
    if (path && !signedPaths.current.has(path)) {
      signedPaths.current.add(path);
      signedUrl("chat-images", path).then((url) => url && setImageUrls((p) => ({ ...p, [path]: url })));
    }
  }, []);

  const markRead = useCallback(async () => {
    await supabase
      .from(table)
      .update({ read_at: new Date().toISOString() })
      .eq(col, relationshipId)
      .neq("sender_id", meId)
      .is("read_at", null);
  }, [supabase, relationshipId, meId, table, col]);

  useEffect(() => {
    markRead();
    const channel = supabase
      .channel(`chat:${table}:${relationshipId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table, filter: `${col}=eq.${relationshipId}` },
        (payload) => {
          const m = payload.new as Message;
          upsert(m);
          if (m.sender_id !== meId && document.visibilityState === "visible") markRead();
        },
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table, filter: `${col}=eq.${relationshipId}` },
        (payload) => upsert(payload.new as Message),
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase, relationshipId, meId, upsert, markRead, table, col]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  async function send(body: string | null, imagePath: string | null) {
    const { data, error } = await supabase
      .from(table)
      .insert({ [col]: relationshipId, sender_id: meId, body, image_path: imagePath })
      .select()
      .single();
    if (error) throw new Error(/row-level security/.test(error.message) ? (table === "gym_messages" ? "ส่งไม่ได้ แพ็กเทรนที่ยิมหมดเกิน 30 วันแล้ว หรือบัญชีถูกระงับ" : "ส่งไม่ได้ ห้องแชทนี้ปิดแล้วหรือบัญชีถูกระงับ") : /body_len|body_check|length/.test(error.message) ? "ข้อความยาวเกิน 4,000 ตัวอักษร" : error.message);
    upsert(data as Message);
  }

  async function sendText(e?: React.FormEvent) {
    e?.preventDefault();
    const body = text.trim();
    if (!body || sending) return;
    setSending(true);
    setError(null);
    try {
      await send(body, null);
      setText("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "ส่งไม่สำเร็จ");
    } finally {
      setSending(false);
    }
  }

  async function sendImage(file?: File) {
    if (!file) return;
    setSending(true);
    setError(null);
    try {
      const { blob, ext } = await compressImage(file);
      const path = await uploadToBucket("chat-images", relationshipId, blob, ext);
      signedPaths.current.add(path); // แสดงจากไฟล์ในเครื่องเลย ไม่ต้องขอ signed URL
      setImageUrls((p) => ({ ...p, [path]: URL.createObjectURL(blob) }));
      await send(text.trim() || null, path);
      setText("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "ส่งรูปไม่สำเร็จ");
    } finally {
      setSending(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  const lastMineRead = [...messages].reverse().find((m) => m.sender_id === meId)?.read_at;

  return (
    <div
      className={
        fill
          ? "flex h-full min-h-0 flex-col overflow-hidden bg-surface md:rounded-[16px] md:border md:border-line"
          : "flex h-[calc(100dvh-12.5rem)] min-h-[420px] flex-col overflow-hidden rounded-[16px] border border-line bg-surface shadow-[var(--shadow-card)] md:h-[calc(100dvh-10rem)]"
      }
    >
      <div className="flex-1 overflow-y-auto bg-chat px-3 py-4 md:px-5" aria-live="polite">
        {messages.length === 0 && (
          <p className="mt-10 text-center text-sm text-muted">เริ่มคุยกับ {otherName} ได้เลย ส่งข้อความ รูป หรือลิงก์ก็ได้</p>
        )}
        <ol className="flex flex-col gap-1.5">
          {messages.map((m, i) => {
            const mine = m.sender_id === meId;
            const day = toLocalISODate(m.created_at);
            const newDay = i === 0 || toLocalISODate(messages[i - 1].created_at) !== day;
            return (
              <li key={m.id} className="flex flex-col">
                {newDay && (
                  <span className="my-3 self-center rounded-full bg-[#ebe6f7] px-3 py-0.5 text-xs text-ink/75">
                    {formatThaiDate(day, "long")}
                  </span>
                )}
                <div className={`flex max-w-[82%] flex-col gap-1 ${mine ? "items-end self-end" : "items-start self-start"}`}>
                  {m.image_path && (
                    <a href={imageUrls[m.image_path]} target="_blank" rel="noreferrer" className="block">
                      {imageUrls[m.image_path] ? (
                        // eslint-disable-next-line @next/next/no-img-element -- signed URL
                        <img src={imageUrls[m.image_path]} alt="รูปที่ส่งในแชท" className="max-h-72 rounded-[14px] object-cover" />
                      ) : (
                        <span className="block h-40 w-56 animate-pulse rounded-[14px] bg-surface-2" />
                      )}
                    </a>
                  )}
                  {m.body && (
                    <p
                      className={`rounded-[16px] px-3.5 py-2 text-[15px] leading-relaxed break-words whitespace-pre-wrap ${
                        mine ? "rounded-br-[4px] bg-chat-mine text-ink" : "rounded-bl-[4px] bg-surface text-ink shadow-[0_1px_2px_rgba(50,21,116,0.08)]"
                      }`}
                    >
                      {splitLinks(m.body).map((part, k) =>
                        part.type === "link" ? (
                          <a key={k} href={part.value} target="_blank" rel="noreferrer noopener" className="underline underline-offset-2">
                            {part.value}
                          </a>
                        ) : (
                          <span key={k}>{part.value}</span>
                        ),
                      )}
                    </p>
                  )}
                  {(m.report_id || (m.renew_invite && viewer?.role === "client")) && (
                    <div className="flex w-72 max-w-full flex-col overflow-hidden rounded-[18px] border border-line bg-surface shadow-[var(--shadow-card)]">
                      {m.report_id && (
                        <Link
                          href={viewer?.role === "trainer" ? `/trainer/clients/${viewer.clientId}/report` : `/client/reports/${m.report_id}`}
                          className="flex items-center gap-3 px-3.5 py-3 hover:bg-surface-2"
                        >
                          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand-ink"><FileText size={18} aria-hidden /></span>
                          <span className="min-w-0 flex-1 text-[15px] font-medium">สรุปความคืบหน้ารายเดือน</span>
                          <ChevronRight size={16} className="shrink-0 text-muted" aria-hidden />
                        </Link>
                      )}
                      {m.renew_invite && viewer?.role === "client" && (
                        <Link href="/client/billing" className={`flex items-center justify-center gap-2 bg-brand-fill px-3.5 py-2.5 text-sm font-semibold text-on-brand hover:brightness-110 ${m.report_id ? "border-t border-line" : ""}`}>
                          <Crown size={16} aria-hidden /> ต่ออายุแพ็กเกจ
                        </Link>
                      )}
                    </div>
                  )}
                  <span className="num px-1 text-[11px] text-muted">{formatTime(m.created_at)}</span>
                </div>
              </li>
            );
          })}
        </ol>
        {lastMineRead && <p className="mt-1 text-right text-[11px] text-muted">อ่านแล้ว</p>}
        <div ref={bottom} />
      </div>

      {error && <p className="bg-red-soft px-4 py-2 text-sm text-red">{error}</p>}
      <form onSubmit={sendText} className="flex items-end gap-2 border-t border-line p-2.5">
        <input ref={fileInput} type="file" aria-hidden accept="image/*" className="sr-only" onChange={(e) => sendImage(e.target.files?.[0])} tabIndex={-1} />
        <button
          type="button"
          onClick={() => fileInput.current?.click()}
          disabled={sending}
          className="flex size-10 shrink-0 items-center justify-center rounded-md text-muted hover:bg-surface-2 hover:text-ink"
          aria-label="ส่งรูป"
        >
          <ImagePlus size={20} />
        </button>
        <textarea
          data-tour="chat"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              sendText();
            }
          }}
          rows={1}
          maxLength={4000}
          placeholder="พิมพ์ข้อความ"
          aria-label="ข้อความ"
          className="max-h-32 min-h-10 flex-1 resize-none rounded-md border border-line bg-surface-2 px-3 py-2 text-[15px] focus:border-brand focus:outline-none"
        />
        <button
          type="submit"
          disabled={sending || !text.trim()}
          className="flex size-10 shrink-0 items-center justify-center rounded-md bg-brand-fill text-on-brand disabled:opacity-40"
          aria-label="ส่ง"
        >
          <Send size={18} />
        </button>
      </form>
    </div>
  );
}
