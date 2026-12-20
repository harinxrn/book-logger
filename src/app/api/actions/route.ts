import { NextResponse } from "next/server";
import { actions, type ActionName } from "@/lib/server/actions";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    action?: string;
    args?: unknown;
  };
  const name = body.action as ActionName | undefined;
  if (!name || !(name in actions)) {
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  }
  try {
    const result = await actions[name](body.args ?? {});
    return NextResponse.json({ result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Something went wrong.";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
