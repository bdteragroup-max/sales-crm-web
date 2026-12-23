"use server";

import prisma from "@/app/lib/db";
import { getUser } from "@/app/lib/dal";
import { sendPushToUser } from "@/app/lib/pushNotification";
import { revalidatePath } from "next/cache";

export async function getAllUsersForBD() {
  try {
    const users = await prisma.user.findMany({
      where: { isActive: true },
      select: { id: true, fullName: true, role: true },
      orderBy: { fullName: 'asc' }
    });
    return { success: true, data: users };
  } catch (error) {
    console.error('Error fetching users:', error);
    return { success: false, error: 'Failed to fetch users' };
  }
}

export async function seedBDWorkTypes() {
  const defaultTypes = [
    { name: 'EV', description: 'EV Charging Station Project' },
    { name: 'New Branch', description: 'New Branch Expansion' },
    { name: 'Factory', description: 'Factory Construction/Renovation' },
    { name: 'Dev', description: 'Software Development / Tech' },
    { name: 'Database Management', description: 'Data & Database Tasks' },
    { name: 'RFID', description: 'RFID System Implementation' },
    { name: 'Outsource', description: 'Outsourcing Tasks' },
    { name: 'Kaizen', description: 'Process Improvement (Kaizen)' }
  ];

  let count = 0;
  for (const type of defaultTypes) {
    const existing = await prisma.bDWorkType.findUnique({
      where: { name: type.name }
    });

    if (!existing) {
      await prisma.bDWorkType.create({
        data: type
      });
      count++;
    }
  }

  return { success: true, seededCount: count };
}

export async function getBDWorkTypes() {
  try {
    const types = await prisma.bDWorkType.findMany({
      include: {
        defaultTemplate: {
          select: { id: true, name: true }
        }
      },
      orderBy: { name: 'asc' }
    });
    return { success: true, data: types };
  } catch (error) {
    console.error(error);
    return { success: false, error: 'Failed to fetch work types' };
  }
}

export async function seedBDWorkflowTemplates() {
  try {
    const templates = [
      {
        name: 'New Branch Template',
        description: 'Standard procedure for opening a new branch',
        workTypeName: 'New Branch',
        steps: [
          { name: 'Coordinate with Manager', orderIndex: 1, checklist: [{ id: '1', label: 'Discuss branch objectives', checked: false, checkedBy: null, checkedAt: null }] },
          { name: 'Survey', orderIndex: 2, checklist: [{ id: '1', label: 'Site visit', checked: false, checkedBy: null, checkedAt: null }, { id: '2', label: 'Competitor analysis', checked: false, checkedBy: null, checkedAt: null }] },
          { name: 'Negotiate Rent', orderIndex: 3, checklist: [{ id: '1', label: 'Propose initial rate', checked: false, checkedBy: null, checkedAt: null }, { id: '2', label: 'Finalize agreement', checked: false, checkedBy: null, checkedAt: null }] },
          { name: 'Request Documents', orderIndex: 4, checklist: [{ id: '1', label: 'Collect ID/Registration', checked: false, checkedBy: null, checkedAt: null }] },
          { name: 'Sign Contract', orderIndex: 5, checklist: [{ id: '1', label: 'Sign physical contract', checked: false, checkedBy: null, checkedAt: null }] }
        ]
      },
      {
        name: 'EV Station Template',
        description: 'Standard procedure for EV Charging Station',
        workTypeName: 'EV',
        steps: [
          { name: 'Site Evaluation', orderIndex: 1, checklist: [{ id: '1', label: 'Power capacity check', checked: false, checkedBy: null, checkedAt: null }] },
          { name: 'Permit Application', orderIndex: 2, checklist: [{ id: '1', label: 'Submit to local authority', checked: false, checkedBy: null, checkedAt: null }] },
          { name: 'Installation', orderIndex: 3, checklist: [{ id: '1', label: 'Install charger', checked: false, checkedBy: null, checkedAt: null }] },
          { name: 'Testing', orderIndex: 4, checklist: [{ id: '1', label: 'System test run', checked: false, checkedBy: null, checkedAt: null }] }
        ]
      }
    ];

    let count = 0;
    for (const t of templates) {
      const existing = await prisma.bDWorkflowTemplate.findFirst({
        where: { name: t.name }
      });
      if (!existing) {
        const template = await prisma.bDWorkflowTemplate.create({
          data: {
            name: t.name,
            description: t.description,
            steps: {
              create: t.steps.map(s => ({
                name: s.name,
                orderIndex: s.orderIndex,
                checklist: s.checklist
              }))
            }
          }
        });

        // Link to work type
        const workType = await prisma.bDWorkType.findUnique({
          where: { name: t.workTypeName }
        });

        if (workType) {
          await prisma.bDWorkType.update({
            where: { id: workType.id },
            data: { defaultTemplateId: template.id }
          });
        }
        count++;
      }
    }
    return { success: true, seededCount: count };
  } catch (error) {
    console.error('Error seeding BD workflow templates:', error);
    return { success: false, error: 'Failed to seed workflow templates' };
  }
}

export async function getBDWorkflowTemplates() {
  try {
    const templates = await prisma.bDWorkflowTemplate.findMany({
      include: {
        steps: { orderBy: { orderIndex: 'asc' } },
        workTypes: true
      },
      orderBy: { name: 'asc' }
    });
    return { success: true, data: templates };
  } catch (error) {
    console.error(error);
    return { success: false, error: 'Failed to fetch templates' };
  }
}

export async function createBDProject(data: {
  name: string;
  objective?: string;
  workTypeId: string;
  customWorkType?: string;
  urgency: string;
  deadline?: Date;
  parentId?: string;
  intakeDate?: Date;
  completedAt?: Date;
  color?: string;
  memberIds?: string[];
}) {
  try {
    const user = await getUser();
    if (!user) {
      return { success: false, error: 'Unauthorized' };
    }

    let finalWorkTypeId = data.workTypeId;

    if (data.workTypeId === 'OTHER' && data.customWorkType) {
      const trimmedName = data.customWorkType.trim();
      let wt = await prisma.bDWorkType.findUnique({ where: { name: trimmedName } });
      if (!wt) {
        wt = await prisma.bDWorkType.create({ data: { name: trimmedName } });
      }
      finalWorkTypeId = wt.id;
    }

    const isAlreadyCompleted = Boolean(data.completedAt);

    const project = await prisma.bDProject.create({
      data: {
        name: data.name,
        objective: data.objective,
        workTypeId: finalWorkTypeId,
        urgency: data.urgency,
        deadline: data.deadline || null,
        requesterId: user.id,
        ownerId: user.id,
        status: isAlreadyCompleted ? 'COMPLETED' : 'PENDING_REVIEW',
        parentId: data.parentId || null,
        intakeDate: data.intakeDate || null,
        completedAt: data.completedAt || null,
        color: data.color || null,
        members: {
          connect: data.memberIds?.map(id => ({ id })) || []
        }
      },
    });

    // Create an initial activity log for creation
    await prisma.bDActivity.create({
      data: {
        projectId: project.id,
        userId: user.id,
        action: isAlreadyCompleted ? 'PROJECT_COMPLETED' : 'PROJECT_CREATED',
        details: isAlreadyCompleted
          ? 'Project brief submitted as already completed.'
          : 'Project brief submitted and is pending review.',
      },
    });

    return { success: true, data: project };
  } catch (error) {
    console.error('Error creating BD project:', error);
    return { success: false, error: 'Failed to create BD project' };
  }
}

export async function getBDProjects() {
  try {
    const projects = await prisma.bDProject.findMany({
      include: {
        workType: true,
        requester: { select: { id: true, fullName: true, employeeId: true } },
        owner: { select: { id: true, fullName: true, employeeId: true } },
        members: { select: { id: true, fullName: true } },
        tasks: {
          orderBy: { orderIndex: 'asc' },
          include: { assignee: { select: { id: true, fullName: true } } }
        },
      },
      orderBy: { updatedAt: 'desc' }
    });
    return { success: true, data: projects };
  } catch (error) {
    console.error('Error fetching BD projects:', error);
    return { success: false, error: 'Failed to fetch BD projects' };
  }
}

export async function getParentBDProjects() {
  try {
    const projects = await prisma.bDProject.findMany({
      where: {
        parentId: null, // Only fetch root projects
        status: { in: ['PENDING_REVIEW', 'IN_PROGRESS', 'ON_HOLD'] }
      },
      select: {
        id: true,
        name: true
      },
      orderBy: { name: 'asc' }
    });
    return { success: true, data: projects };
  } catch (error) {
    console.error('Error fetching parent BD projects:', error);
    return { success: false, error: 'Failed to fetch parent BD projects' };
  }
}

export async function getBDKanbanProjects() {
  try {
    const activeProjects = await prisma.bDProject.findMany({
      where: {
        status: { in: ['PENDING_REVIEW', 'IN_PROGRESS', 'ON_HOLD'] },
        parentId: null
      },
      include: {
        workType: true,
        requester: { select: { id: true, fullName: true, employeeId: true } },
        owner: { select: { id: true, fullName: true, employeeId: true } },
        members: { select: { id: true, fullName: true } },
        tasks: {
          orderBy: { orderIndex: 'asc' },
          include: { assignee: { select: { id: true, fullName: true } } }
        },
        subProjects: {
          select: { id: true, status: true }
        }
      },
      orderBy: { updatedAt: 'desc' }
    });

    const completedProjects = await prisma.bDProject.findMany({
      where: {
        status: 'COMPLETED',
        parentId: null
      },
      include: {
        workType: true,
        requester: { select: { id: true, fullName: true, employeeId: true } },
        owner: { select: { id: true, fullName: true, employeeId: true } },
        members: { select: { id: true, fullName: true } },
        tasks: {
          orderBy: { orderIndex: 'asc' },
          include: { assignee: { select: { id: true, fullName: true } } }
        },
        subProjects: {
          select: { id: true, status: true }
        }
      },
      orderBy: { updatedAt: 'desc' },
      take: 20
    });

    return { success: true, data: [...activeProjects, ...completedProjects] };
  } catch (error) {
    console.error('Error fetching Kanban projects:', error);
    return { success: false, error: 'Failed to fetch Kanban projects' };
  }
}

export async function getBDProjectDetails(id: string) {
  try {
    const project = await prisma.bDProject.findUnique({
      where: { id },
      include: {
        workType: true,
        requester: { select: { id: true, fullName: true, employeeId: true } },
        owner: { select: { id: true, fullName: true, employeeId: true } },
        members: { select: { id: true, fullName: true } },
        tasks: {
          orderBy: { orderIndex: 'asc' },
          include: { assignee: { select: { id: true, fullName: true } } }
        },
        activities: {
          orderBy: { createdAt: 'desc' },
          include: { user: { select: { id: true, fullName: true } } }
        },
        parent: { select: { id: true, name: true, status: true } },
        subProjects: {
          include: {
            owner: { select: { id: true, fullName: true } }
          },
          orderBy: { createdAt: 'desc' }
        }
      }
    });

    if (!project) return { success: false, error: 'Project not found' };

    return { success: true, data: project };
  } catch (error) {
    console.error('Error fetching project details:', error);
    return { success: false, error: 'Failed to fetch project details' };
  }
}

export async function updateBDProject(id: string, data: {
  name?: string;
  objective?: string;
  workTypeId?: string;
  urgency?: string;
  status?: string;
  deadline?: Date | null;
  intakeDate?: Date | null;
  color?: string | null;
  completedAt?: Date | null;
  memberIds?: string[];
  tags?: string[];
}) {
  try {
    const { memberIds, ...restData } = data;
    const project = await prisma.bDProject.update({
      where: { id },
      data: {
        ...restData,
        ...(memberIds ? { members: { set: memberIds.map(id => ({ id })) } } : {})
      }
    });

    // Sync completion date to tasks
    if (data.status === 'COMPLETED' && data.completedAt) {
      await prisma.bDTask.updateMany({
        where: { projectId: id },
        data: {
          status: 'COMPLETED',
          completedAt: data.completedAt
        }
      });
    } else if (data.status === 'COMPLETED') {
      await prisma.bDTask.updateMany({
        where: { projectId: id, status: { not: 'COMPLETED' } },
        data: {
          status: 'COMPLETED',
          completedAt: new Date()
        }
      });
    }

    // Resolve associated support ticket if the project is completed
    if (data.status === 'COMPLETED' && project.supportTicketId) {
      const user = await getUser();

      const ticketToResolve = await prisma.supportTicket.findUnique({ where: { id: project.supportTicketId } });
      if (ticketToResolve && ticketToResolve.status !== 'RESOLVED') {
        await prisma.supportTicket.update({
          where: { id: project.supportTicketId },
          data: {
            status: 'RESOLVED',
            progressPercent: 100,
            resolutionPlan: 'งานโปรเจกต์นี้ได้รับการดำเนินการเสร็จสิ้นแล้ว (Completed via BD Kanban)',
            resolvedAt: new Date()
          }
        });

        await prisma.ticketLog.create({
          data: {
            ticketId: project.supportTicketId,
            userId: user ? user.id : 'SYSTEM',
            action: 'RESOLVED',
            details: 'ปิดงานอัตโนมัติจาก BD Kanban'
          }
        });

        if (ticketToResolve.reporterId) {
          await sendPushToUser(ticketToResolve.reporterId, {
            title: 'ปัญหาของคุณได้รับการแก้ไขแล้ว',
            body: `ทิกเก็ต ${ticketToResolve.ticketNumber} ถูกแก้ไขเรียบร้อยแล้ว (Auto-resolved)`,
            category: 'SUPPORT_TICKET',
            url: `/support/tickets/${ticketToResolve.id}`,
          });
        }
      }

    }

    // Also resolve any tickets attached to the tasks within this project
    if (data.status === 'COMPLETED') {
      const tasksWithTickets = await prisma.bDTask.findMany({
        where: { projectId: id, supportTicketId: { not: null } },
        select: { supportTicketId: true }
      });
      const user = await getUser();
      for (const t of tasksWithTickets) {
        if (t.supportTicketId) {

          const ticketToResolve = await prisma.supportTicket.findUnique({ where: { id: t.supportTicketId } });
          if (ticketToResolve && ticketToResolve.status !== 'RESOLVED') {
            await prisma.supportTicket.update({
              where: { id: t.supportTicketId },
              data: {
                status: 'RESOLVED',
                progressPercent: 100,
                resolutionPlan: 'งานย่อยของโปรเจกต์นี้ได้รับการดำเนินการเสร็จสิ้นแล้ว (Completed via BD Kanban)',
                resolvedAt: new Date()
              }
            });

            await prisma.ticketLog.create({
              data: {
                ticketId: t.supportTicketId,
                userId: user ? user.id : 'SYSTEM',
                action: 'RESOLVED',
                details: 'ปิดงานอัตโนมัติจาก BD Kanban'
              }
            });

            if (ticketToResolve.reporterId) {
              await sendPushToUser(ticketToResolve.reporterId, {
                title: 'ปัญหาของคุณได้รับการแก้ไขแล้ว',
                body: `ทิกเก็ต ${ticketToResolve.ticketNumber} ถูกแก้ไขเรียบร้อยแล้ว (Auto-resolved)`,
                category: 'SUPPORT_TICKET',
                url: `/support/tickets/${ticketToResolve.id}`,
              });
            }
          }

        }
      }
    }

    return { success: true, data: project };
  } catch (error) {
    console.error('Error updating project:', error);
    return { success: false, error: 'Failed to update project' };
  }
}

export async function deleteBDProject(id: string) {
  try {
    // Delete related tasks and activities first (cascade might not be configured)
    await prisma.bDTask.deleteMany({ where: { projectId: id } });
    await prisma.bDActivity.deleteMany({ where: { projectId: id } });
    await prisma.bDProject.delete({ where: { id } });

    return { success: true };
  } catch (error) {
    console.error('Error deleting project:', error);
    return { success: false, error: 'Failed to delete project' };
  }
}

export async function acceptBDProject(projectId: string, templateId?: string) {
  try {
    const user = await getUser();
    if (!user) return { success: false, error: 'Unauthorized' };

    const project = await prisma.bDProject.findUnique({
      where: { id: projectId },
      include: { workType: true }
    });

    if (!project) return { success: false, error: 'Project not found' };

    const finalTemplateId = templateId || project.workType?.defaultTemplateId;

    // Create the tasks if we have a template
    if (finalTemplateId) {
      const template = await prisma.bDWorkflowTemplate.findUnique({
        where: { id: finalTemplateId },
        include: { steps: { orderBy: { orderIndex: 'asc' } } }
      });

      if (template) {
        for (const step of template.steps) {
          await prisma.bDTask.create({
            data: {
              projectId: project.id,
              name: step.name,
              orderIndex: step.orderIndex,
              checklistState: step.checklist ? (step.checklist as any) : undefined,
              status: 'PENDING'
            }
          });
        }
      }
    }

    // Update project status to IN_PROGRESS and assign owner
    await prisma.bDProject.update({
      where: { id: projectId },
      data: {
        status: 'IN_PROGRESS',
        ownerId: user.id
      }
    });

    // Log Activity
    await prisma.bDActivity.create({
      data: {
        projectId,
        userId: user.id,
        action: 'PROJECT_ACCEPTED',
        details: finalTemplateId ? 'Project accepted and tasks generated from template.' : 'Project accepted (no template).'
      }
    });

    return { success: true };
  } catch (error) {
    console.error('Error accepting BD project:', error);
    return { success: false, error: 'Failed to accept project' };
  }
}

export async function updateBDTaskStatus(taskId: string, status: string) {
  try {
    const user = await getUser();
    if (!user) return { success: false, error: 'Unauthorized' };

    const task = await prisma.bDTask.update({
      where: { id: taskId },
      data: {
        status,
        completedAt: status === 'COMPLETED' ? new Date() : null
      }
    });

    await prisma.bDActivity.create({
      data: {
        projectId: task.projectId,
        userId: user.id,
        action: 'TASK_STATUS_CHANGED',
        details: `Task "${task.name}" status updated to ${status}`
      }
    });

    if (status === 'COMPLETED' && task.supportTicketId) {

      const ticketToResolve = await prisma.supportTicket.findUnique({ where: { id: task.supportTicketId } });
      if (ticketToResolve && ticketToResolve.status !== 'RESOLVED') {
        await prisma.supportTicket.update({
          where: { id: task.supportTicketId },
          data: {
            status: 'RESOLVED',
            progressPercent: 100,
            resolutionPlan: 'งานย่อยนี้ได้รับการดำเนินการเสร็จสิ้นแล้ว (Completed via BD Task)',
            resolvedAt: new Date()
          }
        });

        await prisma.ticketLog.create({
          data: {
            ticketId: task.supportTicketId,
            userId: user ? user.id : 'SYSTEM',
            action: 'RESOLVED',
            details: 'ปิดงานอัตโนมัติจาก BD Task'
          }
        });

        if (ticketToResolve.reporterId) {
          await sendPushToUser(ticketToResolve.reporterId, {
            title: 'ปัญหาของคุณได้รับการแก้ไขแล้ว',
            body: `ทิกเก็ต ${ticketToResolve.ticketNumber} ถูกแก้ไขเรียบร้อยแล้ว (Auto-resolved)`,
            category: 'SUPPORT_TICKET',
            url: `/support/tickets/${ticketToResolve.id}`,
          });
        }
      }

    }

    if (status === 'COMPLETED' || status === 'SKIPPED') {
      const allTasks = await prisma.bDTask.findMany({
        where: { projectId: task.projectId }
      });
      const allFinished = allTasks.every(t => t.status === 'COMPLETED' || t.status === 'SKIPPED');

      if (allFinished) {
        const project = await prisma.bDProject.findUnique({
          where: { id: task.projectId },
          include: { subProjects: true }
        });

        if (project && project.status !== 'COMPLETED' && project.status !== 'ON_HOLD') {
          const hasIncompleteSubProjects = project.subProjects && project.subProjects.some(sp => sp.status !== 'COMPLETED');
          if (!hasIncompleteSubProjects) {
            await prisma.bDProject.update({
              where: { id: project.id },
              data: { status: 'COMPLETED', completedAt: new Date() }
            });

            if (project.supportTicketId) {

              const ticketToResolve = await prisma.supportTicket.findUnique({ where: { id: project.supportTicketId } });
              if (ticketToResolve && ticketToResolve.status !== 'RESOLVED') {
                await prisma.supportTicket.update({
                  where: { id: project.supportTicketId },
                  data: {
                    status: 'RESOLVED',
                    progressPercent: 100,
                    resolutionPlan: 'งานโปรเจกต์นี้ได้รับการดำเนินการเสร็จสิ้นแล้ว (Completed via BD Kanban)',
                    resolvedAt: new Date()
                  }
                });

                await prisma.ticketLog.create({
                  data: {
                    ticketId: project.supportTicketId,
                    userId: user ? user.id : 'SYSTEM',
                    action: 'RESOLVED',
                    details: 'ปิดงานอัตโนมัติจาก BD Kanban'
                  }
                });

                if (ticketToResolve.reporterId) {
                  await sendPushToUser(ticketToResolve.reporterId, {
                    title: 'ปัญหาของคุณได้รับการแก้ไขแล้ว',
                    body: `ทิกเก็ต ${ticketToResolve.ticketNumber} ถูกแก้ไขเรียบร้อยแล้ว (Auto-resolved)`,
                    category: 'SUPPORT_TICKET',
                    url: `/support/tickets/${ticketToResolve.id}`,
                  });
                }
              }

            }
          }
        }
      }
    }

    return { success: true, data: task };
  } catch (error) {
    console.error('Error updating task status:', error);
    return { success: false, error: 'Failed to update task status' };
  }
}

export async function updateBDTaskChecklist(taskId: string, checklistState: any) {
  try {
    const user = await getUser();
    if (!user) return { success: false, error: 'Unauthorized' };

    const task = await prisma.bDTask.update({
      where: { id: taskId },
      data: { checklistState }
    });

    // Optionally log activity, but checklist changes might be too noisy if logged every time.
    // Let's not log every single check box click.

    return { success: true, data: task };
  } catch (error) {
    console.error('Error updating task checklist:', error);
    return { success: false, error: 'Failed to update task checklist' };
  }
}

export async function updateBDTaskDueDate(taskId: string, dueDate: Date | null) {
  try {
    const user = await getUser();
    if (!user) return { success: false, error: 'Unauthorized' };

    const task = await prisma.bDTask.update({
      where: { id: taskId },
      data: { dueDate }
    });

    await prisma.bDActivity.create({
      data: {
        projectId: task.projectId,
        userId: user.id,
        action: 'TASK_DUEDATE_CHANGED',
        details: `Due date for task "${task.name}" set to ${dueDate ? dueDate.toLocaleDateString() : 'None'}`
      }
    });

    return { success: true, data: task };
  } catch (error) {
    console.error('Error updating task due date:', error);
    return { success: false, error: 'Failed to update task due date' };
  }
}

export async function blockBDTask(taskId: string, blockedReason: string, waitingOn: string) {
  try {
    const user = await getUser();
    if (!user) return { success: false, error: 'Unauthorized' };

    const oldTask = await prisma.bDTask.findUnique({ where: { id: taskId } });

    const task = await prisma.bDTask.update({
      where: { id: taskId },
      data: { blockedReason, waitingOn, blockedAt: new Date() }
    });

    await prisma.bDActivity.create({
      data: {
        projectId: task.projectId,
        userId: user.id,
        action: 'TASK_BLOCKED',
        details: `Task "${task.name}" marked as blocked. Reason: ${blockedReason}. Waiting on: ${waitingOn}`
      }
    });

    // --- Real-time LINE Alert for Blocked Tasks ---
    if (!oldTask?.blockedReason && blockedReason) {
      try {
        const config = await prisma.departmentLineConfig.findUnique({
          where: { department: "BD" }
        });
        if (config && config.isActive && config.lineGroupId) {
          const { pushLineMessage, bdTaskBlockedMessage } = await import("@/app/lib/lineNotify");
          const msg = bdTaskBlockedMessage({
            title: task.name,
            blockedReason: blockedReason
          });
          await pushLineMessage(config.lineGroupId, [msg], 'crm');
        }
      } catch (err) {
        console.error("Failed to send real-time blocked task alert", err);
      }
    }

    return { success: true, data: task };
  } catch (error) {
    console.error('Error blocking task:', error);
    return { success: false, error: 'Failed to block task' };
  }
}

export async function unblockBDTask(taskId: string) {
  try {
    const user = await getUser();
    if (!user) return { success: false, error: 'Unauthorized' };

    const task = await prisma.bDTask.update({
      where: { id: taskId },
      data: { blockedReason: null, waitingOn: null, blockedAt: null }
    });

    await prisma.bDActivity.create({
      data: {
        projectId: task.projectId,
        userId: user.id,
        action: 'TASK_UNBLOCKED',
        details: `Task "${task.name}" unblocked.`
      }
    });

    return { success: true, data: task };
  } catch (error) {
    console.error('Error unblocking task:', error);
    return { success: false, error: 'Failed to unblock task' };
  }
}

export async function addBDComment(projectId: string, comment: string, mentionedUserIds?: string[]) {
  try {
    const user = await getUser();
    if (!user) return { success: false, error: 'Unauthorized' };

    const project = await prisma.bDProject.findUnique({
      where: { id: projectId },
      select: { name: true }
    });

    await prisma.bDActivity.create({
      data: {
        projectId,
        userId: user.id,
        action: 'COMMENTED',
        details: comment
      }
    });

    if (mentionedUserIds && mentionedUserIds.length > 0 && project) {
      // Snippet for push notification
      const snippet = comment.length > 50 ? comment.substring(0, 50) + '...' : comment;

      for (const targetUserId of mentionedUserIds) {
        if (targetUserId !== user.id) { // Don't notify self
          await sendPushToUser(targetUserId, {
            title: `Mentioned by ${user.fullName}`,
            body: `[${project.name}]: ${snippet}`,
            url: `/bd/projects/${projectId}`,
            category: 'BD_MENTION'
          });
        }
      }
    }

    return { success: true };
  } catch (error) {
    console.error('Error adding comment:', error);
    return { success: false, error: 'Failed to add comment' };
  }
}

// ==========================================
// PULL MODEL (Take งาน)
// ==========================================

export async function claimBDBrief(projectId: string) {
  try {
    const user = await getUser();
    if (!user) return { success: false, error: 'Unauthorized' };

    // Atomic update
    const res = await prisma.bDProject.updateMany({
      where: { id: projectId, ownerId: null },
      data: { ownerId: user.id }
    });

    if (res.count === 0) {
      return { success: false, error: 'งานนี้ถูกรับไปแล้ว (Already claimed)' };
    }

    await prisma.bDActivity.create({
      data: {
        projectId,
        userId: user.id,
        action: 'PROJECT_CLAIMED',
        details: 'User claimed this brief from the pool.'
      }
    });

    return { success: true };
  } catch (error) {
    console.error('Error claiming brief:', error);
    return { success: false, error: 'Failed to claim brief' };
  }
}

export async function releaseBDBrief(projectId: string) {
  try {
    const user = await getUser();
    if (!user) return { success: false, error: 'Unauthorized' };

    await prisma.bDProject.update({
      where: { id: projectId },
      data: { ownerId: null }
    });

    await prisma.bDActivity.create({
      data: {
        projectId,
        userId: user.id,
        action: 'PROJECT_RELEASED',
        details: 'User released this brief back to the pool.'
      }
    });

    return { success: true };
  } catch (error) {
    console.error('Error releasing brief:', error);
    return { success: false, error: 'Failed to release brief' };
  }
}

export async function claimBDTask(taskId: string) {
  try {
    const user = await getUser();
    if (!user) return { success: false, error: 'Unauthorized' };

    // Atomic update
    const res = await prisma.bDTask.updateMany({
      where: { id: taskId, assigneeId: null },
      data: { assigneeId: user.id, status: 'IN_PROGRESS' }
    });

    if (res.count === 0) {
      return { success: false, error: 'งานนี้ถูกรับไปแล้ว (Already claimed)' };
    }

    const task = await prisma.bDTask.findUnique({ where: { id: taskId } });
    if (task) {
      await prisma.bDActivity.create({
        data: {
          projectId: task.projectId,
          userId: user.id,
          action: 'TASK_CLAIMED',
          details: `User claimed task "${task.name}" and started work.`
        }
      });
    }

    return { success: true };
  } catch (error) {
    console.error('Error claiming task:', error);
    return { success: false, error: 'Failed to claim task' };
  }
}

export async function releaseBDTask(taskId: string) {
  try {
    const user = await getUser();
    if (!user) return { success: false, error: 'Unauthorized' };

    const task = await prisma.bDTask.update({
      where: { id: taskId },
      data: { assigneeId: null, status: 'PENDING' }
    });

    await prisma.bDActivity.create({
      data: {
        projectId: task.projectId,
        userId: user.id,
        action: 'TASK_RELEASED',
        details: `User released task "${task.name}" back to the pool.`
      }
    });

    return { success: true };
  } catch (error) {
    console.error('Error releasing task:', error);
    return { success: false, error: 'Failed to release task' };
  }
}

export async function createBDTask(projectId: string, name: string, checklist?: { label: string; checked: boolean; id: string }[]) {
  try {
    const user = await getUser();
    if (!user) return { success: false, error: 'Unauthorized' };

    const project = await prisma.bDProject.findUnique({
      where: { id: projectId },
      include: { tasks: { select: { orderIndex: true } } }
    });

    if (!project) return { success: false, error: 'Project not found' };

    const maxOrder = project.tasks.length > 0 ? Math.max(...project.tasks.map(t => t.orderIndex)) : 0;

    const task = await prisma.bDTask.create({
      data: {
        projectId,
        name,
        orderIndex: maxOrder + 1,
        status: 'PENDING',
        checklistState: checklist ? (checklist as any) : undefined
      }
    });

    await prisma.bDActivity.create({
      data: {
        projectId,
        userId: user.id,
        action: 'TASK_CREATED',
        details: `Task "${name}" was manually created.`
      }
    });

    return { success: true, data: task };
  } catch (error) {
    console.error('Error creating task:', error);
    return { success: false, error: 'Failed to create task' };
  }
}

export async function updateBDTaskName(taskId: string, name: string) {
  try {
    const user = await getUser();
    if (!user) return { success: false, error: 'Unauthorized' };

    await prisma.bDTask.update({
      where: { id: taskId },
      data: { name }
    });

    return { success: true };
  } catch (error) {
    console.error('Error updating task name:', error);
    return { success: false, error: 'Failed to update task name' };
  }
}

export async function deleteBDTask(taskId: string) {
  try {
    const user = await getUser();
    if (!user) return { success: false, error: 'Unauthorized' };

    await prisma.bDTask.delete({
      where: { id: taskId }
    });

    return { success: true };
  } catch (error) {
    console.error('Error deleting task:', error);
    return { success: false, error: 'Failed to delete task' };
  }
}

export async function getAllBDProjects() {
  try {
    const projects = await prisma.bDProject.findMany({
      select: { id: true, name: true, status: true },
      orderBy: { name: 'asc' }
    });
    return { success: true, data: projects };
  } catch (error) {
    console.error('Error fetching projects:', error);
    return { success: false, error: 'Failed to fetch projects' };
  }
}

export interface BulkBDProjectInput {
  name: string;
  objective?: string;
  workTypeName: string;
  urgency?: string;
  status?: string;
  intakeDate?: string | null;
  deadline?: string | null;
  completedAt?: string | null;
  parentName?: string | null;
  parentId?: string | null;
  color?: string | null;
}

const BD_COLOR_MAP: Record<string, string> = {
  'แดงแบรนด์': '#ff2301',
  'แดง': '#ff2301',
  'น้ำเงิน': '#3b82f6',
  'เขียวมรกต': '#10b981',
  'เขียว': '#10b981',
  'ม่วง': '#8b5cf6',
  'ส้มอำพัน': '#f59e0b',
  'ส้ม': '#f59e0b',
  'คราม': '#6366f1',
  'ฟ้าไซแอน': '#06b6d4',
  'ฟ้า': '#06b6d4',
};

function resolveBDColor(raw?: string | null): string {
  if (!raw) return '#ff2301';
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed;
  return BD_COLOR_MAP[trimmed] || '#ff2301';
}

function parseSafeDate(dateStr?: string | null): Date | null {
  if (!dateStr) return null;
  const d = new Date(dateStr);
  return isNaN(d.getTime()) ? null : d;
}

export async function generateBDIntakeExcelTemplate(): Promise<{
  success: boolean;
  base64?: string;
  error?: string;
}> {
  try {
    const user = await getUser();
    if (!user) {
      return { success: false, error: 'Unauthorized' };
    }

    const ExcelJS = (await import('exceljs')).default;

    const [workTypes, parentProjects] = await Promise.all([
      prisma.bDWorkType.findMany({
        select: { name: true, description: true },
        orderBy: { name: 'asc' },
      }),
      prisma.bDProject.findMany({
        where: {
          parentId: null,
          status: { in: ['PENDING_REVIEW', 'IN_PROGRESS', 'ON_HOLD'] },
        },
        select: { name: true },
        orderBy: { name: 'asc' },
      }),
    ]);

    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('รายการแจ้งงาน BD', {
      views: [{ state: 'frozen', ySplit: 1 }],
    });

    sheet.columns = [
      { header: 'ชื่อโครงการ / คำร้องขอ *', key: 'name', width: 38 },
      { header: 'วัตถุประสงค์ & รายละเอียดงาน', key: 'objective', width: 45 },
      { header: 'ประเภทงาน *', key: 'workType', width: 24 },
      { header: 'ความเร่งด่วน', key: 'urgency', width: 18 },
      { header: 'สถานะงาน', key: 'status', width: 24 },
      { header: 'วันที่เปิดรับเรื่อง', key: 'intakeDate', width: 20 },
      { header: 'กำหนดส่งมอบ (Deadline)', key: 'deadline', width: 22 },
      { header: 'วันที่เสร็จสิ้น (เว้นว่างถ้ายังไม่เสร็จ)', key: 'completedAt', width: 30 },
      { header: 'ชื่อโครงการหลัก (ถ้าเป็นงานย่อย)', key: 'parentName', width: 30 },
      { header: 'สีการ์ดโครงการ', key: 'color', width: 16 },
    ];

    const headerRow = sheet.getRow(1);
    headerRow.font = { name: 'Sarabun', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    headerRow.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF1E293B' },
    };
    headerRow.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    headerRow.height = 30;

    // Emphasize Completed Date header in emerald tint so users spot it easily
    const completedHeaderCell = headerRow.getCell(8);
    completedHeaderCell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF065F46' },
    };

    const fmtDate = (offsetDays: number) => {
      const d = new Date();
      d.setDate(d.getDate() + offsetDays);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      return `${y}-${m}-${day}`;
    };

    const wt1 = workTypes[0]?.name || 'EV';
    const wt2 = workTypes[1]?.name || wt1;
    const wt3 = workTypes[2]?.name || wt1;

    // 3 realistic example rows (both unfinished and already-completed jobs)
    const sampleRows = [
      {
        name: '[ตัวอย่าง] สำรวจพื้นที่ติดตั้งสถานีชาร์จ EV สาขาใหม่',
        objective: 'ประเมินศักยภาพพื้นที่และกำลังไฟเพื่อเตรียมเปิดจุดชาร์จใหม่ (ตัวอย่างงานใหม่ที่ยังไม่เสร็จ)',
        workType: wt1,
        urgency: 'ปกติ',
        status: 'ยังไม่เสร็จ (รอพิจารณา)',
        intakeDate: fmtDate(0),
        deadline: fmtDate(14),
        completedAt: '',
        parentName: '',
        color: 'แดงแบรนด์',
      },
      {
        name: '[ตัวอย่าง] พัฒนาแดชบอร์ดติดตามสถานะงานภายในแผนก',
        objective: 'จัดทำหน้ากระดานติดตามความคืบหน้ารายสัปดาห์ (ตัวอย่างงานที่กำลังดำเนินการ)',
        workType: wt2,
        urgency: 'ด่วน',
        status: 'กำลังดำเนินการ',
        intakeDate: fmtDate(-5),
        deadline: fmtDate(10),
        completedAt: '',
        parentName: '',
        color: 'น้ำเงิน',
      },
      {
        name: '[ตัวอย่าง] สรุปข้อมูลเปรียบเทียบคู่แข่งไตรมาสล่าสุด',
        objective: 'รวบรวมตารางราคาและจุดเด่นคู่แข่งส่งทีมผู้บริหารเรียบร้อยแล้ว (ตัวอย่างงานที่ทำเสร็จแล้วก่อนลงระบบ)',
        workType: wt3,
        urgency: 'ปกติ',
        status: 'เสร็จสิ้นแล้ว',
        intakeDate: fmtDate(-4),
        deadline: fmtDate(-1),
        completedAt: fmtDate(-1),
        parentName: '',
        color: 'เขียวมรกต',
      },
    ];

    sampleRows.forEach((sample) => {
      const r = sheet.addRow(sample);
      r.font = { name: 'Sarabun', size: 10, italic: true, color: { argb: 'FF475569' } };
      r.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF8FAFC' },
      };
    });

    // Sheet 2: Reference Guide & Lookup Lists
    const refSheet = workbook.addWorksheet('คู่มือและข้อมูลอ้างอิง', {
      views: [{ state: 'frozen', ySplit: 1 }],
    });

    refSheet.columns = [
      { header: 'ประเภทงานในระบบ (Work Types)', key: 'workType', width: 28 },
      { header: 'ความเร่งด่วน (Urgency)', key: 'urgency', width: 22 },
      { header: 'สถานะงาน (Status)', key: 'status', width: 26 },
      { header: 'สีการ์ดโครงการ', key: 'color', width: 18 },
      { header: 'โครงการหลักในระบบ (Parent Projects)', key: 'parentProject', width: 34 },
      { header: 'คำแนะนำการกรอกข้อมูล', key: 'guide', width: 65 },
    ];

    const refHeader = refSheet.getRow(1);
    refHeader.font = { name: 'Sarabun', size: 11, bold: true, color: { argb: 'FFFFFFFF' } };
    refHeader.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF0F172A' },
    };
    refHeader.alignment = { vertical: 'middle', horizontal: 'center' };
    refHeader.height = 28;

    const urgencies = ['ปกติ', 'ด่วน', 'ด่วนมาก'];
    const statuses = ['ยังไม่เสร็จ (รอพิจารณา)', 'กำลังดำเนินการ', 'ระงับชั่วคราว', 'เสร็จสิ้นแล้ว'];
    const colors = ['แดงแบรนด์', 'น้ำเงิน', 'เขียวมรกต', 'ม่วง', 'ส้มอำพัน', 'คราม', 'ฟ้าไซแอน'];
    const guides = [
      '1. ช่องที่มีเครื่องหมาย * (ชื่อโครงการ และ ประเภทงาน) จำเป็นต้องกรอกทุกแถว',
      '2. กรณี "งานเสร็จแล้ว": กรอกวันที่ในช่อง "วันที่เสร็จสิ้น" (เช่น 2026-12-23 หรือ 23/12/2026 หรือ 23/12/2569) ระบบจะตั้งสถานะเป็น เสร็จสิ้น (COMPLETED) ให้อัตโนมัติ',
      '3. กรณี "งานยังไม่เสร็จ": เว้นว่างช่อง "วันที่เสร็จสิ้น" ระบบจะสร้างตามช่องสถานะงาน (ค่าเริ่มต้นคือ รอการพิจารณา)',
      '4. ช่อง "ประเภทงาน": เลือกจาก Dropdown หรือพิมพ์ชื่อประเภทงานใหม่เองได้ ระบบจะสร้างประเภทงานใหม่ให้อัตโนมัติ',
      '5. รูปแบบวันที่รองรับทั้ง YYYY-MM-DD (2026-12-23), DD/MM/YYYY (23/12/2026), ปี พ.ศ. (23/12/2569) และรูปแบบวันที่ของ Excel',
      '6. แถวที่ขึ้นต้นด้วย [ตัวอย่าง] ระบบจะติ๊กข้ามให้อัตโนมัติตอนอัปโหลด (หรือลบออกในไฟล์ก่อนอัปโหลดก็ได้)',
    ];

    const maxRefRows = Math.max(
      workTypes.length,
      urgencies.length,
      statuses.length,
      colors.length,
      parentProjects.length,
      guides.length
    );

    for (let i = 0; i < maxRefRows; i++) {
      const row = refSheet.addRow({
        workType: workTypes[i]?.name || '',
        urgency: urgencies[i] || '',
        status: statuses[i] || '',
        color: colors[i] || '',
        parentProject: parentProjects[i]?.name || '',
        guide: guides[i] || '',
      });
      row.font = { name: 'Sarabun', size: 10 };
    }

    // Add non-blocking Data Validation dropdowns for rows 2..200 on Sheet 1
    const workTypeFormula =
      workTypes.length > 0
        ? `'คู่มือและข้อมูลอ้างอิง'!$A$2:$A$${workTypes.length + 1}`
        : '"EV,New Branch,Factory,Dev,Kaizen"';

    for (let rowIdx = 2; rowIdx <= 200; rowIdx++) {
      sheet.getCell(`C${rowIdx}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: [workTypeFormula],
        showErrorMessage: false,
      };
      sheet.getCell(`D${rowIdx}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: ['"ปกติ,ด่วน,ด่วนมาก"'],
        showErrorMessage: false,
      };
      sheet.getCell(`E${rowIdx}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: ['"ยังไม่เสร็จ (รอพิจารณา),กำลังดำเนินการ,ระงับชั่วคราว,เสร็จสิ้นแล้ว"'],
        showErrorMessage: false,
      };
      sheet.getCell(`J${rowIdx}`).dataValidation = {
        type: 'list',
        allowBlank: true,
        formulae: ['"แดงแบรนด์,น้ำเงิน,เขียวมรกต,ม่วง,ส้มอำพัน,คราม,ฟ้าไซแอน"'],
        showErrorMessage: false,
      };
    }

    const buffer = await workbook.xlsx.writeBuffer();
    return {
      success: true,
      base64: Buffer.from(buffer).toString('base64'),
    };
  } catch (error: any) {
    console.error('Error generating BD Intake Excel template:', error);
    return {
      success: false,
      error: error?.message || 'ไม่สามารถสร้างไฟล์เทมเพลต Excel ได้',
    };
  }
}

export async function createBulkBDProjects(items: BulkBDProjectInput[]): Promise<{
  success: boolean;
  createdCount?: number;
  completedCount?: number;
  pendingOrActiveCount?: number;
  errors?: string[];
  error?: string;
}> {
  try {
    const user = await getUser();
    if (!user) {
      return { success: false, error: 'Unauthorized' };
    }

    if (!Array.isArray(items) || items.length === 0) {
      return { success: false, error: 'ไม่มีรายการสำหรับนำเข้า' };
    }

    // Preload workTypes & root parent projects once
    const [existingWorkTypes, existingRootProjects] = await Promise.all([
      prisma.bDWorkType.findMany(),
      prisma.bDProject.findMany({
        where: { parentId: null },
        select: { id: true, name: true },
      }),
    ]);

    const workTypeByLowerName = new Map<string, { id: string; name: string }>();
    for (const wt of existingWorkTypes) {
      workTypeByLowerName.set(wt.name.trim().toLowerCase(), { id: wt.id, name: wt.name });
    }

    const parentByLowerName = new Map<string, string>();
    for (const p of existingRootProjects) {
      parentByLowerName.set(p.name.trim().toLowerCase(), p.id);
    }

    let createdCount = 0;
    let completedCount = 0;
    let pendingOrActiveCount = 0;
    const errors: string[] = [];

    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      const rowLabel = `รายการที่ ${i + 1}`;

      try {
        const name = (item.name || '').trim();
        const workTypeName = (item.workTypeName || '').trim();

        if (!name) {
          errors.push(`${rowLabel}: ไม่ได้ระบุชื่อโครงการ`);
          continue;
        }
        if (!workTypeName) {
          errors.push(`${rowLabel} ("${name}"): ไม่ได้ระบุประเภทงาน`);
          continue;
        }

        // Resolve or create workType
        let wt = workTypeByLowerName.get(workTypeName.toLowerCase());
        if (!wt) {
          const createdWt = await prisma.bDWorkType.create({
            data: { name: workTypeName },
          });
          wt = { id: createdWt.id, name: createdWt.name };
          workTypeByLowerName.set(workTypeName.toLowerCase(), wt);
        }

        // Resolve parent project
        let resolvedParentId: string | null = item.parentId || null;
        if (!resolvedParentId && item.parentName?.trim()) {
          resolvedParentId = parentByLowerName.get(item.parentName.trim().toLowerCase()) || null;
        }

        // Normalize urgency
        const validUrgencies = ['Normal', 'High', 'Urgent'];
        const urgency = validUrgencies.includes(item.urgency || '') ? (item.urgency as string) : 'Normal';

        // Parse dates
        const parsedIntakeDate = parseSafeDate(item.intakeDate) || new Date();
        const parsedDeadline = parseSafeDate(item.deadline);
        const parsedCompletedAt = parseSafeDate(item.completedAt);

        // Determine status & completedAt (supports both finished & unfinished jobs)
        let finalStatus = 'PENDING_REVIEW';
        let finalCompletedAt: Date | null = null;

        if (parsedCompletedAt) {
          finalStatus = 'COMPLETED';
          finalCompletedAt = parsedCompletedAt;
        } else if (item.status === 'COMPLETED') {
          finalStatus = 'COMPLETED';
          finalCompletedAt = parsedIntakeDate;
        } else if (item.status === 'IN_PROGRESS' || item.status === 'ON_HOLD') {
          finalStatus = item.status;
          finalCompletedAt = null;
        } else {
          finalStatus = 'PENDING_REVIEW';
          finalCompletedAt = null;
        }

        const project = await prisma.bDProject.create({
          data: {
            name,
            objective: item.objective?.trim() || null,
            workTypeId: wt.id,
            urgency,
            status: finalStatus,
            requesterId: user.id,
            ownerId: user.id,
            intakeDate: parsedIntakeDate,
            deadline: parsedDeadline,
            completedAt: finalCompletedAt,
            parentId: resolvedParentId,
            color: resolveBDColor(item.color),
          },
        });

        await prisma.bDActivity.create({
          data: {
            projectId: project.id,
            userId: user.id,
            action: finalStatus === 'COMPLETED' ? 'PROJECT_COMPLETED' : 'PROJECT_CREATED',
            details:
              finalStatus === 'COMPLETED'
                ? 'Imported via BD Intake Excel upload (already completed).'
                : 'Imported via BD Intake Excel upload.',
          },
        });

        createdCount++;
        if (finalStatus === 'COMPLETED') {
          completedCount++;
        } else {
          pendingOrActiveCount++;
        }
      } catch (rowErr: any) {
        console.error(`Error importing BD row ${i + 1}:`, rowErr);
        errors.push(`${rowLabel}: ${rowErr?.message || 'เกิดข้อผิดพลาดในการบันทึก'}`);
      }
    }

    revalidatePath('/bd/dashboard');
    revalidatePath('/bd/kanban');
    revalidatePath('/bd/my-work');
    revalidatePath('/bd/reports');

    return {
      success: true,
      createdCount,
      completedCount,
      pendingOrActiveCount,
      errors,
    };
  } catch (error: any) {
    console.error('Error in createBulkBDProjects:', error);
    return {
      success: false,
      error: error?.message || 'เกิดข้อผิดพลาดในการนำเข้าข้อมูลโครงการ BD',
    };
  }
}
