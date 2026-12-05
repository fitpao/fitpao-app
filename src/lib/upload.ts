"use client";

import { createClient } from "@/lib/supabase/client";
import { fileExtension } from "@/lib/format";

export type Bucket = "form-videos" | "meal-photos" | "chat-images" | "body-photos" | "medical-docs" | "kyc-docs" | "promo" | "pic-staging" | "ai-drafts" | "avatars" | "pay-slips" | "pay-info";

/**
 * อัปโหลดจากเบราว์เซอร์ตรงเข้า Supabase Storage (ไม่ผ่าน server ของเรา → ไม่ติดเพดาน body ของ Server Actions)
 * โฟลเดอร์แรกของ path ต้องเป็น client_id หรือ relationship_id ตาม storage policy ใน migration
 */
export async function uploadToBucket(bucket: Bucket, folder: string, file: File | Blob, ext: string): Promise<string> {
  const supabase = createClient();
  const path = `${folder}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${ext}`;
  const { error } = await supabase.storage.from(bucket).upload(path, file, {
    cacheControl: "3600",
    contentType: file.type || undefined,
    upsert: false,
  });
  if (error) throw new Error(error.message);
  return path;
}

/**
 * อัปโหลดพร้อมแสดง % (ใช้กับวิดีโอ) — เรียก Storage REST API ตรงด้วย XHR เพราะ supabase-js ยังไม่มี progress callback
 * ถ้าต้องการไฟล์ใหญ่กว่า 50 MB หรือเน็ตไม่เสถียร ให้เปลี่ยนเป็น resumable upload (TUS) — ดู README
 */
export async function uploadWithProgress(
  bucket: Bucket,
  folder: string,
  file: File,
  onProgress: (pct: number) => void,
): Promise<string> {
  const supabase = createClient();
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error("กรุณาเข้าสู่ระบบใหม่");

  const path = `${folder}/${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${fileExtension(file)}`;
  const url = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/${bucket}/${path}`;
  const apikey = (process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)!;

  await new Promise<void>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.setRequestHeader("apikey", apikey);
    xhr.setRequestHeader("x-upsert", "false");
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      let message = `อัปโหลดไม่สำเร็จ (${xhr.status})`;
      try {
        message = JSON.parse(xhr.responseText).message ?? message;
      } catch {}
      reject(new Error(message));
    };
    xhr.onerror = () => reject(new Error("การเชื่อมต่อขาด ลองใหม่อีกครั้ง"));
    xhr.send(file);
  });
  return path;
}

/** ย่อรูปจากมือถือ (มัก 3–8 MB) ให้เหลือด้านยาว 1600px ก่อนอัปโหลด — ถ้าย่อไม่ได้จะคืนไฟล์เดิม */
export async function compressImage(file: File, maxDim = 1600, quality = 0.82): Promise<{ blob: Blob; ext: string }> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
    if (blob && blob.size < file.size) return { blob, ext: "jpg" };
  } catch {
    // เช่น HEIC บนเบราว์เซอร์ที่ถอดรหัสไม่ได้ → ส่งไฟล์เดิม
  }
  return { blob: file, ext: fileExtension(file) };
}

export async function signedUrl(bucket: Bucket, path: string, expiresIn = 3600): Promise<string | null> {
  const supabase = createClient();
  const { data } = await supabase.storage.from(bucket).createSignedUrl(path, expiresIn);
  return data?.signedUrl ?? null;
}
