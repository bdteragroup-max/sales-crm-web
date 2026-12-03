import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/app/lib/db';
import { getUser } from '@/app/lib/dal';
import { sendPushToUser } from '@/app/lib/pushNotification';

export async function POST(request: NextRequest) {
  try {
    const user = await getUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const data = await request.json();
    const { cardId, message } = data;

    if (!cardId || !message) {
      return NextResponse.json({ error: 'Missing required fields' }, { status: 400 });
    }

    const comment = await prisma.kanbanComment.create({
      data: {
        cardId,
        userId: user.id,
        message
      },
      include: {
        card: true
      }
    });

    await prisma.kanbanActivityLog.create({
      data: {
        cardId,
        userId: user.id,
        actionType: 'COMMENTED',
        details: 'Added a comment'
      }
    });

    // Parse mentions and create notifications
    try {
      const usersList = await prisma.user.findMany({
        where: { isActive: true },
        select: { id: true, fullName: true, employeeId: true, employeeSale: { select: { nickname: true } } }
      });

      const employeeIds = usersList.map(u => u.employeeId).filter(Boolean);
      let nicknameMap = new Map<string, string>();
      try {
        const employees = await (prisma as any).employees.findMany({
          where: { emp_id: { in: employeeIds } },
          select: { emp_id: true, nickname: true }
        });
        employees.forEach((e: any) => {
          if (e.nickname) nicknameMap.set(e.emp_id, e.nickname);
        });
      } catch (e) {
        console.warn('Could not fetch from employees table', e);
      }

      const usersWithNicknames = usersList.map(u => {
        const nickname = nicknameMap.get(u.employeeId) || u.employeeSale?.nickname;
        return {
          id: u.id,
          fullName: nickname ? `${u.fullName} (${nickname})` : u.fullName
        };
      });

      const sortedUsers = usersWithNicknames.filter(u => u.fullName).sort((a, b) => b.fullName.length - a.fullName.length);
      const mentionedUserIds = new Set<string>();

      let tempMessage = message;
      for (const u of sortedUsers) {
        if (tempMessage.includes(`@${u.fullName}`)) {
          mentionedUserIds.add(u.id);
          tempMessage = tempMessage.split(`@${u.fullName}`).join(''); // Remove to prevent substring matches
        }
      }

      for (const mentionedId of Array.from(mentionedUserIds)) {
        if (mentionedId !== user.id) {
          await sendPushToUser(mentionedId, {
            title: 'มีคนกล่าวถึงคุณ (Mention)',
            body: `${user.fullName} กล่าวถึงคุณในความคิดเห็นในการ์ด "${comment.card?.title || 'Kanban'}"`,
            url: '/marketing/kanban',
            category: 'kanban_mention'
          }).catch(console.error);
        }
      }
    } catch (mentionError) {
      console.error('Failed to parse mentions or send notifications:', mentionError);
    }

    return NextResponse.json(comment);
  } catch (error: any) {
    console.error('Error in POST /api/marketing/kanban/comments:', error);
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const user = await getUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const body = await request.json();
    const id = searchParams.get('id') || body.id;
    const message = body.message;

    if (!id) {
      return NextResponse.json({ error: 'Missing comment ID' }, { status: 400 });
    }
    if (!message || !message.trim()) {
      return NextResponse.json({ error: 'Comment message cannot be empty' }, { status: 400 });
    }

    const existingComment = await prisma.kanbanComment.findUnique({ where: { id } });
    if (!existingComment) {
      return NextResponse.json({ error: 'Comment not found' }, { status: 404 });
    }

    const updatedComment = await prisma.kanbanComment.update({
      where: { id },
      data: {
        message: message.trim(),
        updatedAt: new Date()
      }
    });

    await prisma.kanbanActivityLog.create({
      data: {
        cardId: existingComment.cardId,
        userId: user.id,
        actionType: 'EDITED_COMMENT',
        details: `Edited comment`
      }
    });

    return NextResponse.json(updatedComment);
  } catch (error: any) {
    console.error('Error in PATCH /api/marketing/kanban/comments:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const user = await getUser();
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const body = await request.json().catch(() => ({}));
    const id = searchParams.get('id') || body?.id;

    if (!id) {
      return NextResponse.json({ error: 'Missing comment ID' }, { status: 400 });
    }

    const existingComment = await prisma.kanbanComment.findUnique({ where: { id } });
    if (!existingComment) {
      return NextResponse.json({ error: 'Comment not found' }, { status: 404 });
    }

    await prisma.kanbanComment.delete({ where: { id } });

    await prisma.kanbanActivityLog.create({
      data: {
        cardId: existingComment.cardId,
        userId: user.id,
        actionType: 'DELETED_COMMENT',
        details: `Deleted comment`
      }
    });

    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('Error in DELETE /api/marketing/kanban/comments:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}

