import Link from "next/link";
import { notFound } from "next/navigation";
import { Gift, QrCode, Trophy } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { getSwitches } from "@/lib/switches";
import { createAdminClient } from "@/lib/supabase/admin";
import { bangkok } from "@/lib/onsite";
import { formatDateTime, formatThaiDate } from "@/lib/dates";
import { KIND_LABEL, leaderboard, levelInfo, PERIOD_LABEL, questProgress, visitsOf, xpOf, XP, VISIT_RADIUS_M } from "@/lib/quests";
import { boardPlayers, checkinGyms, friendsOf, gymNames, loadFacts, questList, questPlayer } from "@/lib/quest-data";
import { addFriend, claimQuest, removeFriend, saveQuestSettings, startQuests, stopQuests } from "@/actions/quests";
import { partners as promoPartners } from "@/lib/promo-data";
import { voucherTitle, type VoucherRow } from "@/lib/promo";
import { CheckinNear } from "@/components/quests/checkin-near";
import { QrSvg } from "@/components/onsite/qr";
import { AdminNotice } from "@/components/admin/notice";
import { Input, Label } from "@/components/ui/field";
import { Badge, EmptyState, PageHeader, Panel, PanelHeader } from "@/components/ui/misc";
import { ConfirmButton } from "@/components/ui/confirm-button";
import { SubmitButton } from "@/components/ui/submit-button";

export const metadata = { title: "ภารกิจ" };

const TABS = [
  { key: "", label: "ภารกิจ" },
  { key: "rewards", label: "รางวัล" },
  { key: "board", label: "กระดาน" },
  { key: "history", label: "ประวัติ" },
  { key: "settings", label: "ตั้งค่า" },
] as const;
const STATUS: Record<string, { label: string; tone: "green" | "yellow" | "red" | "neutral" }> = {
  ok: { label: "นับแล้ว", tone: "green" }, pending: { label: "รอบันทึกการฝึก", tone: "yellow" }, flagged: { label: "รอทีมงานตรวจ", tone: "yellow" }, void: { label: "ไม่นับ", tone: "neutral" },
};
const METHOD: Record<string, string> = { qr: "สแกน QR", gps: "ตำแหน่ง", session: "เช็คอินกับเทรนเนอร์" };

export default async function QuestsPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string; tab?: string }> }) {
  const me = await requireRole("client");
  if (!(await getSwitches()).quests) notFound();
  const sp = await searchParams;
  const tab = TABS.some((t) => t.key === sp.tab) ? (sp.tab as string) : "";
  const player = await questPlayer(me.id);

  if (!player?.playing) {
    return (
      <div className="flex flex-col gap-5">
        <PageHeader title="ภารกิจ" description="เช็คอินยิมจริง ฝึกสม่ำเสมอ เก็บ XP เลเวล และรางวัลจากยิมพันธมิตร" />
        <AdminNotice ok={sp.ok} error={sp.error} />
        <Panel className="flex flex-col gap-4 p-5">
          <p className="flex items-center gap-2 text-lg font-semibold"><Trophy size={22} className="text-brand" aria-hidden /> {player ? "ภารกิจปิดอยู่" : "เริ่มเล่นภารกิจ"}</p>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-[15px]">
            <li>เช็คอินที่ยิม: สแกน QR ที่เคาน์เตอร์ยิมพันธมิตร หรือใช้ตำแหน่งมือถือเมื่ออยู่ในรัศมี {VISIT_RADIUS_M} ม. ของยิม</li>
            <li>แต้มมาจากสิ่งที่ทำจริงเท่านั้น: บันทึกการฝึก เทรนกับเทรนเนอร์ เช็คอินยิม ไม่ใช้น้ำหนักหรือสัดส่วนร่างกาย</li>
            <li>กระดานแสดงชื่อเล่นเฉพาะคนที่เลือกขึ้นกระดาน ไม่มีใครเห็นว่าคุณอยู่ที่ไหนตอนนี้</li>
            <li>ใช้ตำแหน่งเฉพาะตอนกดเช็คอิน และไม่เก็บตำแหน่งของคุณ เก็บแค่ยิมที่เช็คอินและระยะห่างจากยิม ปิดภารกิจได้ทุกเมื่อ</li>
          </ul>
          <form action={startQuests} className="flex flex-wrap items-end gap-2">
            <Label hint="แสดงบนกระดานแทนชื่อจริง">ชื่อเล่น<Input name="nickname" required minLength={2} maxLength={20} defaultValue={player?.nickname ?? ""} placeholder="เช่น ชายสายเหล็ก" className="w-56" /></Label>
            <SubmitButton>{player ? "เปิดภารกิจอีกครั้ง" : "เริ่มเลย"}</SubmitButton>
          </form>
        </Panel>
      </div>
    );
  }

  const db = createAdminClient();
  const today = bangkok(Date.now()).date;
  const sw = await getSwitches();
  const [allQuests, gyms, names, friends, partners, claimsRes, sponsors] = await Promise.all([
    questList(), checkinGyms(), gymNames(), friendsOf(me.id),
    db.from("gyms").select("id").eq("partner", true).eq("status", "active"),
    db.from("quest_claims").select("id, quest_id, xp, reward_label, reward_code, reward_status, reward_expires, reward_gym_id, used_at, created_at").eq("client_id", me.id).order("created_at", { ascending: false }).limit(100),
    sw.ads ? promoPartners() : Promise.resolve([]),
  ]);
  // sponsor quests only while ดีลและโฆษณา is on, always with the sponsor's name
  const quests = allQuests.filter((q) => q.kind !== "sponsor" || (sw.ads && sponsors.some((p) => p.id === q.partner_id)));
  const rewardIds = quests.map((q) => q.reward_voucher_id).filter((x): x is string => !!x);
  const { data: rewardCodes } = rewardIds.length ? await db.from("vouchers").select("id, kind, value").in("id", rewardIds) : { data: [] };
  const sponsorOf = (q: (typeof quests)[number]) => sponsors.find((p) => p.id === q.partner_id)?.name ?? "";
  const rewardOf = (q: (typeof quests)[number]) => {
    const v = (rewardCodes ?? []).find((x) => x.id === q.reward_voucher_id) as Pick<VoucherRow, "kind" | "value"> | undefined;
    return q.reward_label ?? (v ? `โค้ด${voucherTitle(v)} จาก ${sponsorOf(q)}` : null);
  };
  const buddies = friends.mutual.filter((f) => f.playing).map((f) => f.id);
  const facts = await loadFacts([me.id, ...buddies]);
  const mine = facts.get(me.id)!;
  const titles = new Map(quests.map((q) => [q.id, q.title]));
  const claims = claimsRes.data ?? [];
  claims.forEach((c) => !titles.has(c.quest_id as string) && titles.set(c.quest_id as string, "ภารกิจ"));
  const x = xpOf(mine, today, (id) => titles.get(id) ?? "ภารกิจ", (id) => names.get(id) ?? "ยิม");
  const lv = levelInfo(x.total);
  const partnerIds = (partners.data ?? []).map((g) => g.id as string);
  const prog = quests
    .filter((q) => q.metric !== "partner_gyms" || partnerIds.length > 0)
    .map((q) => ({ q, p: questProgress(mine, q, { today, partnerGyms: partnerIds, buddies: buddies.map((b) => facts.get(b)!) }) }));
  const ready = prog.filter((r) => r.p.done && !r.p.claimed).length;
  const rewardsReady = claims.filter((c) => c.reward_status === "ready" && (c.reward_expires as string) >= today);
  const todayGyms = mine.visits.filter((v) => v.day === today).map((v) => v.gymId);
  const friendRows = [...friends.mutual.map((f) => ({ ...f, s: "คู่หู" })), ...friends.waiting.map((f) => ({ ...f, s: "รอเพื่อนเพิ่มกลับ" })), ...friends.incoming.map((f) => ({ ...f, s: "เพิ่มคุณแล้ว เพิ่มรหัสเขากลับเพื่อเป็นคู่หู" }))];

  return (
    <div className="flex flex-col gap-5">
      <PageHeader title="ภารกิจ" description="เช็คอินยิมจริง ฝึกสม่ำเสมอ เก็บ XP เลเวล และรางวัลจากยิมพันธมิตร" />
      <AdminNotice ok={sp.ok} error={sp.error} />

      <Panel className="flex flex-col gap-2 p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <p className="text-lg font-semibold">เลเวล {lv.level} · {lv.name}</p>
          <p className="num text-sm text-muted"><b className="text-base text-ink">{x.total}</b> XP · เดือนนี้ {x.month}</p>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={lv.pct} aria-valuemin={0} aria-valuemax={100} aria-label="ความคืบหน้าถึงเลเวลถัดไป"><div className="h-full bg-brand" style={{ width: `${lv.pct}%` }} /></div>
        <p className="text-sm text-muted">{ready ? `ภารกิจสำเร็จ รับได้ ${ready} อย่าง` : lv.next ? `อีก ${lv.next - x.total} XP ถึงเลเวล ${lv.level + 1} ${lv.nextName}` : "เลเวลสูงสุดแล้ว"}{rewardsReady.length ? ` · มีรางวัลรอใช้ ${rewardsReady.length}` : ""}</p>
      </Panel>

      <nav aria-label="ภารกิจ" className="flex gap-1 overflow-x-auto rounded-[12px] bg-surface-2 p-1">
        {TABS.map((t) => (
          <Link key={t.key} href={t.key ? `/client/quests?tab=${t.key}` : "/client/quests"} aria-current={tab === t.key ? "page" : undefined}
            className={`flex-1 rounded-[9px] px-2.5 py-2 text-center text-sm whitespace-nowrap sm:px-3 ${tab === t.key ? "bg-surface font-semibold text-ink shadow-sm" : "text-muted"}`}>
            {t.label}{t.key === "" && ready ? ` (${ready})` : t.key === "rewards" && rewardsReady.length ? ` (${rewardsReady.length})` : ""}
          </Link>
        ))}
      </nav>

      {tab === "" && (
        <>
          <Panel>
            <PanelHeader title="เช็คอินยิม" />
            <div className="flex flex-col gap-3 p-4">
              <p className="flex items-start gap-2 text-[15px]"><QrCode size={20} className="mt-0.5 shrink-0 text-brand" aria-hidden /><span>ที่ยิมพันธมิตร: เปิดกล้องมือถือสแกน QR ที่จอหน้าเคาน์เตอร์ ได้ {XP.visit} XP (ยิมใหม่ +{XP.newGym})</span></p>
              <CheckinNear gyms={gyms} done={todayGyms} />
              <p className="text-xs text-muted">เช็คอินด้วยตำแหน่งได้ {XP.visitGps} XP (ยิมใหม่ +{XP.newGymGps}) นับเมื่อบันทึกการฝึกหรือเทรนกับเทรนเนอร์ในวันเดียวกัน · นับวันละครั้งต่อยิม · การเช็คอินไม่ใช่บัตรเข้ายิม</p>
            </div>
          </Panel>
          <section className="flex flex-col gap-2">
            <h2 className="text-lg font-semibold">ภารกิจ</h2>
            {prog.length === 0 ? <EmptyState title="ยังไม่มีภารกิจที่เปิดอยู่" /> : prog.map(({ q, p }) => (
              <Panel key={q.id} className="flex flex-col gap-2 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 font-semibold">{q.title}<Badge tone={q.kind === "gym" || q.kind === "sponsor" ? "blue" : "neutral"}>{q.kind === "gym" ? `ยิม: ${names.get(q.gym_id!) ?? ""}` : q.kind === "sponsor" ? `สปอนเซอร์: ${sponsorOf(q)}` : KIND_LABEL[q.kind]}</Badge></p>
                    <p className="text-[15px] text-muted">{q.description}</p>
                  </div>
                  <p className="num shrink-0 text-sm font-semibold">+{q.xp} XP</p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-2" aria-hidden><div className={`h-full ${p.done ? "bg-green" : p.broken ? "bg-red" : "bg-series-1"}`} style={{ width: `${p.target ? (p.value / p.target) * 100 : 0}%` }} /></div>
                  <span className="num w-14 text-right text-sm">{p.value}/{p.target}</span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                  <span>{PERIOD_LABEL[q.period]}{rewardOf(q) ? ` · รางวัล: ${rewardOf(q)}` : ""}{p.note ? ` · ${p.note}` : ""}</span>
                  {p.claimed ? <Badge tone="green">สำเร็จแล้ว</Badge> : p.done ? <form action={claimQuest}><input type="hidden" name="quest_id" value={q.id} /><SubmitButton size="sm">รับ {rewardOf(q) ? "รางวัล" : "XP"}</SubmitButton></form> : null}
                </div>
              </Panel>
            ))}
          </section>
        </>
      )}

      {tab === "rewards" && (
        <section className="flex flex-col gap-3">
          {rewardsReady.length === 0 ? <EmptyState title="ยังไม่มีรางวัลรอใช้" body="ทำภารกิจของยิมพันธมิตรให้ครบ จะได้รหัสรางวัลไปใช้ที่เคาน์เตอร์" /> : rewardsReady.map((c) => (
            <Panel key={c.id as string} className="flex flex-col items-center gap-3 p-5 text-center sm:flex-row sm:text-left">
              <QrSvg text={c.reward_code as string} label={`รหัสรางวัล ${c.reward_code}`} className="size-40" />
              <div className="flex flex-col gap-1">
                <p className="flex items-center justify-center gap-2 font-semibold sm:justify-start"><Gift size={18} className="text-brand" aria-hidden />{c.reward_label}</p>
                <p className="num text-3xl font-semibold tracking-[0.2em]">{c.reward_code}</p>
                <p className="text-sm text-muted">แสดงที่เคาน์เตอร์{names.get(c.reward_gym_id as string) ?? ""} ให้พนักงานสแกน ใช้ได้ครั้งเดียว ถึง {formatThaiDate(c.reward_expires as string, "short")}</p>
              </div>
            </Panel>
          ))}
          {claims.some((c) => c.reward_code && !(c.reward_status === "ready" && (c.reward_expires as string) >= today)) && (
            <Panel>
              <PanelHeader title="ใช้แล้ว / หมดอายุ" />
              <ul className="divide-y divide-line">
                {claims.filter((c) => c.reward_code && !(c.reward_status === "ready" && (c.reward_expires as string) >= today)).map((c) => (
                  <li key={c.id as string} className="flex flex-wrap justify-between gap-2 px-4 py-2 text-sm"><span>{c.reward_label}</span><span className="text-muted">{c.used_at ? `ใช้เมื่อ ${formatDateTime(c.used_at as string)}` : "หมดอายุ"}</span></li>
                ))}
              </ul>
            </Panel>
          )}
        </section>
      )}

      {tab === "board" && <Board me={me.id} board={player.board} today={today} />}

      {tab === "history" && (
        <>
          <Panel>
            <PanelHeader title="ประวัติเช็คอิน" />
            {visitsOf(mine).length === 0 ? <p className="p-4 text-[15px] text-muted">ยังไม่เคยเช็คอิน</p> : (
              <ul className="divide-y divide-line">
                {[...visitsOf(mine)].reverse().slice(0, 40).map((v) => (
                  <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-[15px]">
                    <span className="min-w-0">{names.get(v.gymId) ?? "ยิม"}<span className="block text-xs text-muted">{formatDateTime(v.at)} · {METHOD[v.method]}</span></span>
                    <Badge tone={STATUS[v.status].tone}>{STATUS[v.status].label}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel>
            <PanelHeader title="XP ที่ได้" />
            {x.events.length === 0 ? <p className="p-4 text-[15px] text-muted">ยังไม่มี</p> : (
              <ul className="divide-y divide-line">
                {x.events.slice(0, 40).map((e, i) => <li key={i} className="flex justify-between gap-2 px-4 py-2 text-sm"><span>{e.label} <span className="text-muted">· {formatThaiDate(e.day, "short")}</span></span><span className="num font-medium">+{e.xp}</span></li>)}
              </ul>
            )}
          </Panel>
        </>
      )}

      {tab === "settings" && (
        <>
          <Panel>
            <PanelHeader title="ชื่อเล่นและกระดาน" />
            <form action={saveQuestSettings} className="flex flex-col gap-3 p-4">
              <Label hint="แสดงบนกระดานแทนชื่อจริง">ชื่อเล่น<Input name="nickname" required minLength={2} maxLength={20} defaultValue={player.nickname} className="w-56" /></Label>
              <label className="flex items-center gap-2 text-[15px]"><input type="checkbox" name="board" defaultChecked={player.board} className="size-4" /> ขึ้นกระดานรายเดือน (แสดงชื่อเล่น เลเวล และ XP เดือนนี้)</label>
              <div><SubmitButton>บันทึก</SubmitButton></div>
            </form>
          </Panel>
          <Panel>
            <PanelHeader title="คู่หู" />
            <div className="flex flex-col gap-3 p-4 text-[15px]">
              <p>รหัสของคุณ <b className="num tracking-[0.15em]">{player.friend_code}</b> <span className="text-sm text-muted">ส่งให้เพื่อน แล้วเพิ่มรหัสของกันและกัน เช็คอินยิมเดียวกันภายใน 90 นาทีนับเป็นวันฝึกคู่</span></p>
              <form action={addFriend} className="flex flex-wrap items-end gap-2">
                <Label>รหัสเพื่อน<Input name="code" required maxLength={10} autoCapitalize="characters" className="num w-40 uppercase" placeholder="K7M2QX" /></Label>
                <SubmitButton variant="secondary">เพิ่ม</SubmitButton>
              </form>
              {friendRows.length > 0 && (
                <ul className="divide-y divide-line rounded-[12px] border border-line">
                  {friendRows.map((f) => (
                    <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                      <span>{f.nickname} <span className="text-xs text-muted">· {f.s}</span></span>
                      <form action={removeFriend}><input type="hidden" name="friend_id" value={f.id} /><SubmitButton size="sm" variant="secondary">เอาออก</SubmitButton></form>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </Panel>
          <Panel className="flex flex-wrap items-center justify-between gap-3 p-4">
            <p className="text-[15px]">ปิดภารกิจ: ออกจากกระดานและคู่หู ประวัติและรางวัลยังเก็บไว้</p>
            <form action={stopQuests}><ConfirmButton message="ปิดภารกิจ? เปิดใหม่ได้ทุกเมื่อ ประวัติและรางวัลยังอยู่" className="h-9 rounded-md border border-line px-3 text-sm font-medium">ปิดภารกิจ</ConfirmButton></form>
          </Panel>
        </>
      )}
    </div>
  );
}

/** the monthly board: players who opted in, by nickname */
async function Board({ me, board, today }: { me: string; board: boolean; today: string }) {
  const players = await boardPlayers();
  const facts = await loadFacts(players.map((p) => p.clientId));
  const rows = leaderboard(players, facts, today);
  return (
    <Panel>
      <PanelHeader title={`กระดานเดือนนี้ (${formatThaiDate(`${today.slice(0, 7)}-01`, "full").replace(/^1\s/, "")})`} />
      {rows.length === 0 ? <p className="p-4 text-[15px] text-muted">ยังไม่มีใครเก็บ XP เดือนนี้</p> : (
        <ol className="divide-y divide-line">
          {rows.map((r, i) => (
            <li key={r.clientId} className={`flex items-center gap-3 px-4 py-2.5 text-[15px] ${r.clientId === me ? "bg-brand-soft" : ""}`}>
              <span className="num w-6 text-right font-semibold text-muted">{i + 1}</span>
              <span className="min-w-0 flex-1">{r.nickname}{r.clientId === me ? " (คุณ)" : ""}<span className="block text-xs text-muted">เลเวล {r.level.level} {r.level.name}</span></span>
              <span className="num font-semibold">{r.month} XP</span>
            </li>
          ))}
        </ol>
      )}
      <p className="border-t border-line px-4 py-2 text-xs text-muted">{board ? "คุณอยู่บนกระดาน (ปิดได้ที่ ตั้งค่า)" : "คุณยังไม่ขึ้นกระดาน เปิดได้ที่ ตั้งค่า"} · XP มาจากการฝึกและเช็คอินจริง ไม่ใช้น้ำหนักหรือสัดส่วนร่างกาย</p>
    </Panel>
  );
}
