import { NextResponse } from "next/server";
import { connectDB } from "@/lib/mongo";
import { User } from "@/lib/models";

export async function GET() {
  try {
    await connectDB();
    /* ★ v3.36 (F-06): بلا كشف حالة قاعدة البيانات للعموم — المراقبة عبر رمز الاستجابة
       (200 سليم / 503 خلل) والتفاصيل الداخلية في سجلات الخادم حصراً */
    return NextResponse.json({
      ok: true,
      app: "مركز أيت تقرين",
      time: new Date().toISOString(),
    });
  } catch {
    return NextResponse.json({ ok: false, app: "مركز أيت تقرين" }, { status: 503 });
  }
}
