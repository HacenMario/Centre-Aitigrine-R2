/**
 * رد المركز على التقييم (★ v3.31 — إدارة السمعة)
 * PUT: الإدارة فقط — يضيف/يعدّل الرد المهني الذي يظهر للجميع تحت التعليق؛
 * نص فارغ = إزالة الرد. كل عملية توثَّق في سجل التدقيق.
 */
import { NextRequest } from "next/server";
import { ok, fail, handle } from "@/lib/api-helpers";
import { Rating } from "@/lib/models";
import { requireUser } from "@/lib/auth";
import { logAudit } from "@/lib/audit";

type Ctx = { params: Promise<{ id: string }> };

export async function PUT(req: NextRequest, ctx: Ctx) {
  return handle(async () => {
    const me = await requireUser(["admin"]);
    const { id } = await ctx.params;
    const b = await req.json().catch(() => ({}));
    const text = String(b.reply || "").trim().slice(0, 600);
    const r = await Rating.findById(id);
    if (!r) return fail(404, "التقييم غير موجود");
    r.reply = text;
    r.replyAt = text ? new Date() : null;
    r.replyBy = text ? me._id : null;
    await r.save();
    await logAudit(
      { _id: me._id, name: me.name, role: me.role },
      "ratings.reply",
      `تقييم: ${id}`,
      text ? "إضافة رد المركز" : "إزالة الرد",
      id
    );
    return ok({ updated: true, reply: r.reply, replyAt: r.replyAt });
  });
}
