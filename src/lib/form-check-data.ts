import "server-only";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { one } from "@/lib/one";
import type { FormCheck, FormCheckComment, Profile } from "@/types/db";

/** โหลดคลิปตรวจฟอร์ม + signed URL + คอมเมนต์ (RLS ตัดสิทธิ์ให้แล้ว: เห็นเฉพาะเจ้าของคลิปกับโค้ชของเขา) */
export async function loadFormCheck(id: string) {
  const supabase = await createClient();
  const { data: fc } = await supabase
    .from("form_checks")
    .select("*, client:profiles!form_checks_client_id_fkey(id, full_name)")
    .eq("id", id)
    .maybeSingle();
  if (!fc) notFound();

  const [{ data: signed }, { data: rawComments }] = await Promise.all([
    supabase.storage.from("form-videos").createSignedUrl(fc.video_path, 60 * 60 * 2),
    supabase
      .from("form_check_comments")
      .select("*, author:profiles(full_name, role)")
      .eq("form_check_id", id)
      .order("created_at"),
  ]);

  // anyone other than the client who comments on a clip is a coach (a previous coach's profile may no longer be visible)
  const comments = (rawComments ?? []).map((c) => {
    const author = one(c.author) as Pick<Profile, "full_name" | "role"> | null;
    const isClient = c.author_id === fc.client_id;
    return {
      ...(c as FormCheckComment),
      author_name: author?.full_name || (isClient ? "ลูกค้า" : "โค้ชคนก่อน"),
      is_trainer: !isClient,
    };
  });

  return {
    formCheck: fc as FormCheck,
    client: one(fc.client) as Pick<Profile, "id" | "full_name"> | null,
    videoUrl: signed?.signedUrl ?? null,
    comments,
  };
}
