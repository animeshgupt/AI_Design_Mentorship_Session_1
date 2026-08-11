import { NextRequest, NextResponse } from 'next/server';
import { fetchGoals, createGoal, updateGoal, deleteGoal, computeGoalProgress } from '@/lib/goals';

export async function GET() {
  try {
    const { configured, goals } = await fetchGoals();
    if (!configured) return NextResponse.json({ configured: false, goals: [] });

    const progress = await computeGoalProgress(goals);
    return NextResponse.json({ configured: true, goals: progress });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const { topicIds, targetDate }: { topicIds: string[]; targetDate?: string | null } = await req.json();

  if (!topicIds?.length) {
    return NextResponse.json({ error: 'A goal needs at least one topic' }, { status: 400 });
  }

  try {
    const goal = await createGoal(topicIds, targetDate);
    return NextResponse.json({ goal });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const { id, topicIds, targetDate }: {
    id: string;
    topicIds?: string[];
    targetDate?: string | null;
  } = await req.json();

  if (!id) {
    return NextResponse.json({ error: 'Missing id' }, { status: 400 });
  }

  try {
    await updateGoal(id, { topicIds, targetDate });
    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  const { id }: { id: string } = await req.json();

  if (!id) {
    return NextResponse.json({ error: 'Missing id' }, { status: 400 });
  }

  try {
    await deleteGoal(id);
    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
