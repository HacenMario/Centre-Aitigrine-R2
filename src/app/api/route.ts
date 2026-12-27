import { NextResponse } from "next/server";

/* ★ v3.36 (F-06): حذف رد القالب الافتراضي «Hello world» — الجذر لا يكشف أي شيء */
export function GET() {
  return NextResponse.json({ error: "Not found" }, { status: 404 });
}
