import { DB, DMemo, DRoute, DUser, files, getDb, nextId, persist } from './db';
import { viewAt } from './visibility';

export class HttpError extends Error {
  constructor(public status: number, message: string, public errors?: Record<string, string[]>) { super(message); }
}
export interface Ctx { db: DB; me: DUser | null; params: Record<string, string>; query: Record<string, any>; body: any }
type Out = { status: number; data: unknown };
const ok = (data: unknown): Out => ({ status: 200, data });
const created = (data: unknown): Out => ({ status: 201, data });
const noContent = (): Out => ({ status: 204, data: undefined });

const need = (c: Ctx): DUser => { if (!c.me) throw new HttpError(401, 'Unauthenticated.'); return c.me; };
const shape = (u: DUser, db: DB) => {
  const unit = u.unit_id ? db.units.find((x) => x.id === u.unit_id) : null;
  const department = unit ? db.departments.find((d) => d.id === unit.department_id) : null;
  const faculty = department ? db.faculties.find((f) => f.id === department.faculty_id) : null;
  const headedUnit = u.role === 'unit_head' ? db.units.find((x) => x.head_user_id === u.id) ?? null : null;
  const isOrgAccount = u.role === 'org_account';
  const displayTitle = isOrgAccount
    ? u.account_scope_type === 'faculty' ? 'Faculty Account'
      : u.account_scope_type === 'department' ? 'Department Account'
      : unit?.name ? `Unit Account · ${unit.name}` : 'Unit Account'
    : u.role === 'unit_head'
      ? (headedUnit?.name ? `Unit Head · ${headedUnit.name}` : 'Unit Head')
      : u.role === 'super_admin' ? 'Super Administrator'
      : u.role === 'admin' ? 'Administrator'
      : u.role === 'principal_officer' ? 'Principal Officer'
      : u.designation || u.position || u.title || 'Staff';

  return {
    id: u.id, 
    name: u.name, 
    email: u.email, 
    role: u.role, 
    title: u.title ?? null,
    position: u.position ?? null,
    designation: u.designation ?? null,
    display_title: displayTitle,
    is_org_account: isOrgAccount,
    account_scope_type: u.account_scope_type ?? null,
    account_scope_id: u.account_scope_id ?? null,
    unit_id: u.unit_id,
    is_executive: u.is_executive, 
    can_send_global_broadcast: u.can_send_global_broadcast,
    staff_no: u.staff_no,
    unit_name: unit?.name || null,
    department_id: department?.id || null,
    department_name: department?.name || null,
    faculty_name: faculty?.name || null,
    head_unit_id: headedUnit?.id ?? null,
    head_unit_name: headedUnit?.name ?? null,
    must_change_password: !!u.must_change_password,
  };
};
const val = (c: Ctx, f: Record<string, string>) => { const errors: Record<string, string[]> = {}; for (const [k, m] of Object.entries(f)) if (c.body?.[k] === undefined || c.body[k] === '' || c.body[k] === null) errors[k] = [m]; if (Object.keys(errors).length) throw new HttpError(422, 'Validation failed.', errors); };

function viewerRoute(c: Ctx, memoId: number, routeId?: number): DRoute {
  const me = need(c);
  const rows = c.db.recipients.filter((r) => r.memo_id === memoId && r.user_id === me.id && (!routeId || r.route_id === routeId));
  if (!rows.length) throw new HttpError(404, 'Not found.');           // no existence leak
  const route = c.db.routes.find((r) => r.id === rows[rows.length - 1].route_id);
  if (!route || route.memo_id !== memoId) throw new HttpError(404, 'Not found.');
  return route;
}
const routeIdOf = (c: Ctx) => Number(c.body?.route_id ?? c.query?.route_id ?? 0) || undefined;

function assertCanSend(c: Ctx, type: string, ids: number[]) {
  const me = need(c);
  if (type === 'global' && !(me.role === 'super_admin' || me.can_send_global_broadcast)) throw new HttpError(403, 'You do not have global broadcast permission.');
  if (type === 'internal_unit' && ids.some((id) => c.db.users.find((u) => u.id === id)?.unit_id !== me.unit_id)) throw new HttpError(403, 'Internal unit memos can only go to members of your unit.');
  if (type === 'peer' && ids.some((id) => !c.db.users.find((u) => u.id === id && u.is_active))) throw new HttpError(422, 'Unknown or inactive recipient.');
}

const canSeeHidden = (memo: DMemo, me: DUser) => memo.created_by === me.id || me.role === 'super_admin';

function distributionFor(db: DB, memoId: number, me: DUser) {
  const seeHidden = canSeeHidden(db.memos.find((m) => m.id === memoId)!, me);
  return (db.distributionTargets ?? [])
    .filter((target) => target.memo_id === memoId && (seeHidden || !target.hidden))
    .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id)
    .map((target) => ({ type: target.target_type, id: target.target_id, label: target.label, hidden: target.hidden }));
}

function ccRecipientsFor(db: DB, memoId: number) {
  return db.recipients
    .filter((recipient) => recipient.memo_id === memoId && recipient.recipient_type === 'cc')
    .filter((recipient, index, rows) => rows.findIndex((row) => row.user_id === recipient.user_id) === index)
    .map((recipient) => {
      const user = db.users.find((u) => u.id === recipient.user_id);
      return { id: recipient.user_id, name: user?.name ?? null, staff_no: user?.staff_no ?? null };
    });
}

function memoShow(c: Ctx) {
  const me = need(c); const id = Number(c.params.id); const db = c.db;
  const memo = db.memos.find((m) => m.id === id);
  let route: DRoute;
  try {
    route = viewerRoute(c, id, routeIdOf(c));
  } catch (error) {
    if (me.role !== 'super_admin') throw error;
    route = db.routes.find((r) => r.memo_id === id && r.kind === 'origin')!;
    if (!route) throw error;
  }
  const sentOnly = c.query.view === 'sent';
  const v = sentOnly
    ? { notes: [], annotations: [], replies: [], minutes: [], minuteReplies: [] }
    : viewAt(db, id, route.path, me.id);
  const row = db.recipients.filter((r) => r.memo_id === id && r.user_id === me.id && r.route_id === route.id)[0];
  if (row && !row.read_at) { row.read_at = new Date().toISOString(); persist(db); }
  const doc = db.docs.find((d) => d.memo_id === id)!;
  const authorIds = new Set([...v.notes.map((n) => n.author_id), ...v.replies.map((r) => r.author_id), ...v.annotations.map((a) => a.author_id), ...v.minutes.map((m) => m.author_id), ...v.minuteReplies.map((r) => r.author_id)]);
  const authors = Object.fromEntries(db.users.filter((u) => authorIds.has(u.id)).map((u) => [u.id, { id: u.id, name: u.name,  is_executive: u.is_executive }]));
  return ok({
    memo: { id: memo!.id, ref_no: memo!.ref_no, subject: memo!.subject, priority: memo!.priority, status: memo!.status, routing_type: memo!.routing_type, created_by: memo!.created_by },
    route: { id: route.id, kind: route.kind, depth: route.depth },
    document: { 
      url: doc.kind === 'template' ? null : `/api/v1/memos/${id}/file`, 
      mime: doc.mime, 
      page_count: doc.page_count, 
      page_dims: doc.page_dims,
      kind: doc.kind,
      template: doc.kind === 'template' ? doc.template : undefined
    },
    annotations: v.annotations, notes: v.notes, replies: v.replies, minutes: v.minutes, minuteReplies: v.minuteReplies, authors,
    attachments: (db.attachments ?? []).filter((a) => a.memo_id === id),
    distribution: distributionFor(db, id, me),
    cc_recipients: ccRecipientsFor(db, id),
  });
}

function forward(c: Ctx, dry: boolean) {
  const me = need(c); const db = c.db; const memoId = Number(c.params.id); const b = c.body;
  const parent = viewerRoute(c, memoId, Number(b.from_route_id) || undefined);
  const ids: number[] = [...new Set<number>((b.recipient_ids ?? []).map(Number))];
  if (!ids.length) throw new HttpError(422, 'Choose at least one recipient.');
  assertCanSend(c, 'peer', ids);
  const seen = viewAt(db, memoId, parent.path, me.id);
  for (const r of b.rules ?? []) {
    const pool = r.target_type === 'sticky_note' ? seen.notes : r.target_type === 'minute' ? seen.minutes : seen.annotations;
    if (!pool.some((x) => x.id === Number(r.target_id))) throw new HttpError(422, 'Invalid visibility target.');
  }
  const id = nextId(db, 'routes');
  const route: DRoute = { id, memo_id: memoId, parent_route_id: parent.id, depth: parent.depth + 1, path: `${parent.path}${id}/`, kind: 'forward', from_user_id: me.id,
    annotation_mode: b.include_annotations ? 'all' : 'none', note_mode: b.note_mode ?? 'all', hidden_classifications: b.hidden_classifications ?? [], message: b.message ?? null };
  db.routes.push(route);
  const rules = (b.rules ?? []).map((r: any) => ({ route_id: id, target_type: r.target_type, target_id: Number(r.target_id), effect: r.effect }));
  db.rules.push(...rules);
  if (dry) {
    const recipients = ids.map((uid) => {
      const v = viewAt(db, memoId, route.path, uid);
      const u = db.users.find((x) => x.id === uid);
      return {
        recipient_id: uid,
        recipient: { id: uid, name: u?.name ?? '' },
        notes: v.notes,
        annotations: v.annotations,
        replies: v.replies,
        minutes: v.minutes,
        minute_replies: v.minuteReplies,
      };
    });
    db.routes.pop(); db.rules.splice(db.rules.length - rules.length, rules.length);
    const first = recipients[0];
    return ok({
      notes: first.notes,
      annotations: first.annotations,
      replies: first.replies,
      minutes: first.minutes,
      minute_replies: first.minute_replies,
      recipients,
    });
  }
  for (const uid of ids) db.recipients.push({ id: nextId(db, 'recipients'), memo_id: memoId, route_id: id, user_id: uid, recipient_type: 'to', read_at: null, action_state: 'none' });
  persist(db);
  return created({ forward_id: id });
}

type H = (c: Ctx) => Out | Promise<Out>;
export const routes: { method: string; re: RegExp; keys: string[]; h: H }[] = [];
function on(method: string, path: string, h: H) {
  const keys: string[] = [];
  const re = new RegExp('^' + path.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$');
  routes.push({ method, re, keys, h });
}

on('get', '/memos/:id/tracking', (c) => {
  const me = need(c); const db = c.db; const id = Number(c.params.id);
  const memo = db.memos.find((m) => m.id === id);
  if (!memo) throw new HttpError(404, 'Not found.');
  const isRecipient = db.recipients.some((r) => r.memo_id === id && r.user_id === me.id);
  if (memo.created_by !== me.id && !isRecipient && me.role !== 'super_admin') throw new HttpError(403, 'You do not have access to this memo.');
  const seeHidden = canSeeHidden(memo, me);
  const rows = db.recipients.filter((r) => r.memo_id === id);
  const shapeRecipient = (r: typeof rows[number]) => {
    const user = db.users.find((u) => u.id === r.user_id);
    return {
      user: { id: r.user_id, name: user?.name ?? '', staff_no: user?.staff_no ?? '' },
      delivered_at: r.delivered_at ?? null,
      read_at: r.read_at,
      status: r.read_at ? 'read' : r.delivered_at ? 'delivered' : 'pending',
    };
  };
  const unique = (type: string) => rows.filter((r) => r.recipient_type === type).filter((r, index, list) => list.findIndex((row) => row.user_id === r.user_id) === index);
  return ok({
    memo: {
      id: memo.id, ref_no: memo.ref_no, subject: memo.subject, sent_at: memo.sent_at,
      has_thru_chain: false, current_thru_index: 0, thru_completed_at: null,
    },
    thru_chain: [],
    to_recipients: unique('to').map(shapeRecipient),
    cc_recipients: unique('cc').map(shapeRecipient),
    distribution: distributionFor(db, id, me),
    distribution_recipients: unique('distribution')
      .filter((recipient) => seeHidden || !recipient.is_hidden_recipient)
      .map((recipient) => ({ ...shapeRecipient(recipient), hidden: seeHidden && !!recipient.is_hidden_recipient })),
  });
});

on('post', '/auth/login', (c) => {
  val(c, { email: 'Enter your email.', password: 'Enter your password.' });
  const identifier = String(c.body.email).toLowerCase();
  const u = c.db.users.find((x) => x.is_active && (x.email.toLowerCase() === identifier || x.staff_no.toLowerCase() === identifier));
  if (!u || u.password !== c.body.password) throw new HttpError(422, 'Email or password is incorrect.');
  return ok({ token: `mock-${u.id}`, user: shape(u, c.db), must_change_password: !!u.must_change_password });
});
on('get', '/auth/me', (c) => ok(shape(need(c), c.db)));
on('post', '/auth/logout', () => noContent());
on('get', '/users/search', (c) => {
  const me = need(c); const q = String(c.query.q ?? '').toLowerCase();
  return ok(c.db.users
    .filter((u) => u.is_active && u.id !== me.id && u.role !== 'super_admin'
      && (u.name.toLowerCase().includes(q) || u.staff_no.toLowerCase().startsWith(q)
        || (u.designation ?? '').toLowerCase().includes(q) || (u.position ?? '').toLowerCase().includes(q)))
    .slice(0, 20)
    .map((u) => {
      const unit = u.unit_id ? c.db.units.find((x) => x.id === u.unit_id) : null;
      return {
        id: u.id, name: u.name, unit_id: u.unit_id, unit_name: unit?.name ?? null,
        title: u.title ?? null, position: u.position ?? null, designation: u.designation ?? null,
      };
    }));
});

on('get', '/memos', (c) => {
  const me = need(c); const box = c.query.box ?? 'inbox'; const db = c.db;
  const pageValue = c.query.page === undefined ? 1 : Number(c.query.page);
  const perPageValue = c.query.per_page === undefined ? 20 : Number(c.query.per_page);
  if (!Number.isInteger(pageValue) || pageValue < 1 || !Number.isInteger(perPageValue) || perPageValue < 1) {
    throw new HttpError(422, 'Invalid pagination parameters.');
  }
  const page = pageValue;
  const perPage = Math.min(100, perPageValue);
  const held = new Set(db.recipients.filter((r) => r.user_id === me.id).map((r) => r.memo_id));
  const allRows = db.memos.filter((m) => held.has(m.id) && (box === 'drafts' ? m.status === 'draft' && m.created_by === me.id : box === 'sent' ? m.status !== 'draft' && m.created_by === me.id : m.status !== 'draft' && m.created_by !== me.id))
    .sort((a, b) => b.id - a.id).map((m) => {
      const a = db.users.find((u) => u.id === m.created_by)!;
      const unread = db.recipients.some((r) => r.memo_id === m.id && r.user_id === me.id && !r.read_at && m.created_by !== me.id);
      return { id: m.id, ref_no: m.ref_no, subject: m.subject, priority: m.priority, status: m.status, sent_at: m.sent_at, unread, author: { id: a.id, name: a.name } };
    });
  const total = allRows.length;
  const lastPage = Math.max(1, Math.ceil(total / perPage));
  const offset = (page - 1) * perPage;
  const data = allRows.slice(offset, offset + perPage);
  return ok({
    data,
    meta: {
      current_page: page,
      last_page: lastPage,
      per_page: perPage,
      total,
      from: data.length ? offset + 1 : null,
      to: data.length ? offset + data.length : null,
    },
    links: {
      first: `/api/v1/memos?box=${box}&page=1&per_page=${perPage}`,
      last: `/api/v1/memos?box=${box}&page=${lastPage}&per_page=${perPage}`,
      prev: page > 1 ? `/api/v1/memos?box=${box}&page=${page - 1}&per_page=${perPage}` : null,
      next: page < lastPage ? `/api/v1/memos?box=${box}&page=${page + 1}&per_page=${perPage}` : null,
    },
  });
});
on('post', '/memos', (c) => {
  const me = need(c); const db = c.db;
  
  // Check if this is a template memo (JSON) or file upload (FormData)
  const isTemplate = c.body && typeof c.body === 'object' && c.body.kind === 'template';
  
  if (isTemplate) {
    // Template memo
    const { subject, routing_type, priority, page_count, page_dims, template } = c.body;
    if (!subject || !template) throw new HttpError(422, 'Validation failed.');
    
    const id = nextId(db, 'memos');
    db.memos.push({ 
      id, 
      ref_no: `UI/${me.unit_id === 2 ? 'ICT' : 'REG'}/2026/${String(id).padStart(4, '0')}`, 
      subject, 
      created_by: me.id, 
      origin_unit_id: me.unit_id, 
      routing_type: routing_type || 'peer', 
      priority: priority || 'normal', 
      status: 'draft', 
      sent_at: null 
    });
    
    // Store template data
    db.docs.push({ 
      memo_id: id, 
      kind: 'template',
      mime: 'application/json', 
      page_count: page_count || 1, 
      page_dims: page_dims || null, 
      template,
      file_key: null 
    });
    
    const rid = nextId(db, 'routes');
    db.routes.push({ 
      id: rid, 
      memo_id: id, 
      parent_route_id: null, 
      depth: 0, 
      path: `/${rid}/`, 
      kind: 'origin', 
      from_user_id: me.id, 
      annotation_mode: 'all', 
      note_mode: 'all', 
      hidden_classifications: [], 
      message: null 
    });
    
    db.recipients.push({ 
      id: nextId(db, 'recipients'), 
      memo_id: id, 
      route_id: rid, 
      user_id: me.id, 
      recipient_type: 'author', 
      read_at: null, 
      action_state: 'none' 
    });
    
    persist(db);
    return created({ id, ref_no: db.memos.find((m) => m.id === id)!.ref_no });
  } else {
    // File upload memo
    const fd = c.body as FormData;
    const subject = String(fd.get('subject') ?? ''); 
    const routing = String(fd.get('routing_type') ?? 'peer'); 
    const file = fd.get('file');
    
    if (!subject || !(file instanceof Blob)) throw new HttpError(422, 'Validation failed.', { file: ['Choose a document.'] });
    const allowedMimes = ['application/pdf', 'image/png', 'image/jpeg'];
    if (file.type && !allowedMimes.includes(file.type)) {
      throw new HttpError(422, 'Validation failed.', {
        file: ['Only PDF, PNG, and JPEG files are supported. Word documents (.doc, .docx) are not supported and must be exported to PDF first.'],
      });
    }
    if (routing === 'global') assertCanSend(c, 'global', []);
    
    const id = nextId(db, 'memos'); 
    const dims: { w: number; h: number }[] = [];
    for (let i = 0; fd.get(`page_dims[${i}][w]`); i++) {
      dims.push({ w: Number(fd.get(`page_dims[${i}][w]`)), h: Number(fd.get(`page_dims[${i}][h]`)) });
    }
    
    const key = `up-${id}`;
    return (async () => {
      const finalMime = file.type || 'application/pdf';
      const finalBuffer = await file.arrayBuffer();
      
      files.set(key, finalBuffer);
      db.memos.push({ 
        id, 
        ref_no: `UI/${me.unit_id === 2 ? 'ICT' : 'REG'}/2026/${String(id).padStart(4, '0')}`, 
        subject, 
        created_by: me.id, 
        origin_unit_id: me.unit_id, 
        routing_type: routing as any, 
        priority: String(fd.get('priority') ?? 'normal'), 
        status: 'draft', 
        sent_at: null 
      });
      
      db.docs.push({ 
        memo_id: id, 
        kind: 'file',
        mime: finalMime, 
        page_count: Number(fd.get('page_count') ?? 1),
        page_dims: dims.length ? dims : null,
        file_key: key,
        template: undefined
      });
      
      const rid = nextId(db, 'routes');
      db.routes.push({ 
        id: rid, 
        memo_id: id, 
        parent_route_id: null, 
        depth: 0, 
        path: `/${rid}/`, 
        kind: 'origin', 
        from_user_id: me.id, 
        annotation_mode: 'all', 
        note_mode: 'all', 
        hidden_classifications: [], 
        message: null 
      });
      
      db.recipients.push({ 
        id: nextId(db, 'recipients'), 
        memo_id: id, 
        route_id: rid, 
        user_id: me.id, 
        recipient_type: 'author', 
        read_at: null, 
        action_state: 'none' 
      });
      
      persist(db);
      return created({ id, ref_no: db.memos.find((m) => m.id === id)!.ref_no });
    })();
  }
});
on('get', '/memos/:id', memoShow);
on('get', '/memos/:id/file', (c) => {
  viewerRoute(c, Number(c.params.id));
  const doc = c.db.docs.find((d) => d.memo_id === Number(c.params.id))!;
  if (!doc.file_key) throw new HttpError(404, 'File not found');
  return ok(files.get(doc.file_key)!);
});
on('post', '/memos/:id/attachments', (c) => {
  const me = need(c); const memoId = Number(c.params.id); const db = c.db;
  const memo = db.memos.find((m) => m.id === memoId);
  if (!memo || memo.created_by !== me.id) throw new HttpError(403, 'Only the author can attach documents.');
  if (memo.status !== 'draft') throw new HttpError(409, 'Attachments can only be added while the memo is a draft.');

  const raw = c.body instanceof FormData ? c.body.get('document') : c.body?.document;
  const uploaded = raw && typeof raw === 'object' ? raw as File : null;
  const id = nextId(db, 'attachments');
  const attachment = {
    id,
    memo_id: memoId,
    name: uploaded?.name || 'document',
    mime: uploaded?.type || 'application/octet-stream',
    size: uploaded?.size ?? 0,
    url: `/api/v1/memos/${memoId}/attachments/${id}/file`,
  };
  db.attachments.push(attachment); persist(db);
  return created(attachment);
});
on('get', '/memos/:id/attachments/:attachmentId/file', (c) => {
  const memoId = Number(c.params.id); viewerRoute(c, memoId);
  const attachment = (c.db.attachments ?? []).find((a) => a.id === Number(c.params.attachmentId) && a.memo_id === memoId);
  if (!attachment) throw new HttpError(404, 'Not found.');
  return ok(new Blob(['Demo attachment'], { type: attachment.mime ?? undefined }));
});
on('post', '/memos/:id/send', (c) => {
  const me = need(c); const db = c.db; const id = Number(c.params.id);
  const memo = db.memos.find((m) => m.id === id);
  if (!memo || memo.created_by !== me.id || memo.status !== 'draft') throw new HttpError(403, 'Only the author can send a draft.');
  const uniqueIds = (values: unknown) => [...new Set<number>((Array.isArray(values) ? values : []).map(Number).filter((value) => value > 0))];
  const picked = uniqueIds(c.body?.recipient_ids);
  const recipientUnitIds = uniqueIds(c.body?.recipient_unit_ids);
  const ccIds = uniqueIds(c.body?.cc_user_ids);
  const distribution = Array.isArray(c.body?.distribution) ? c.body.distribution : [];
  const doc = db.docs.find((d) => d.memo_id === id);
  const isTemplate = doc?.kind === 'template';
  if ((ccIds.length || distribution.length) && (!isTemplate || memo.routing_type !== 'peer')) {
    throw new HttpError(422, 'Distribution and CC recipients are only available on template memos sent to specific recipients.');
  }

  let targets = picked;
  if (memo.routing_type === 'global') targets = db.users.filter((u) => u.is_active && u.id !== me.id).map((u) => u.id);
  if (memo.routing_type === 'internal_unit' && !picked.length) targets = db.users.filter((u) => u.is_active && u.id !== me.id && u.unit_id === me.unit_id).map((u) => u.id);
  if (recipientUnitIds.length) {
    targets = [...new Set([...targets, ...db.users.filter((u) => u.is_active && recipientUnitIds.includes(Number(u.unit_id))).map((u) => u.id)])];
  }
  targets = targets.filter((uid) => uid !== me.id);

  const distributionRows: { target_type: 'faculty' | 'unit' | 'user'; target_id: number; label: string; hidden: boolean }[] = [];
  const distributionMembers = new Map<number, boolean>();
  for (const entry of distribution) {
    const targetType = String(entry?.target_type ?? '');
    const targetId = Number(entry?.target_id);
    if (!targetId) continue;
    let memberIds: number[] = [];
    let label = '';
    if (targetType === 'faculty') {
      const faculty = db.faculties.find((f) => f.id === targetId);
      if (!faculty) throw new HttpError(422, 'Unknown distribution target.');
      label = faculty.name;
      const departmentIds = db.departments.filter((d) => d.faculty_id === faculty.id).map((d) => d.id);
      const unitIds = db.units.filter((u) => departmentIds.includes(u.department_id)).map((u) => u.id);
      memberIds = db.users.filter((u) => u.is_active && u.unit_id && unitIds.includes(u.unit_id)).map((u) => u.id);
    } else if (targetType === 'unit') {
      const unit = db.units.find((u) => u.id === targetId);
      if (!unit) throw new HttpError(422, 'Unknown distribution target.');
      label = unit.name;
      memberIds = db.users.filter((u) => u.is_active && u.unit_id === unit.id).map((u) => u.id);
    } else if (targetType === 'user') {
      const person = db.users.find((u) => u.id === targetId && u.is_active);
      if (!person) throw new HttpError(422, 'Unknown distribution target.');
      label = person.name;
      memberIds = [person.id];
    } else {
      throw new HttpError(422, 'Unknown distribution target.');
    }
    distributionRows.push({ target_type: targetType as 'faculty' | 'unit' | 'user', target_id: targetId, label, hidden: !!entry.hidden });
    for (const memberId of memberIds) {
      if (memberId === me.id || targets.includes(memberId)) continue;
      const previous = distributionMembers.get(memberId);
      distributionMembers.set(memberId, previous === undefined ? !!entry.hidden : (previous && !!entry.hidden));
    }
  }

  // CC never duplicates the TO audience or distribution members.
  const forcedCc = ccIds.filter((uid) => uid !== me.id && !targets.includes(uid) && !distributionMembers.has(uid));
  const distributionIds = [...distributionMembers.keys()].filter((uid) => !forcedCc.includes(uid));
  const finalIds = [...targets, ...forcedCc, ...distributionIds];

  if (memo.routing_type === 'peer' && !finalIds.length) throw new HttpError(422, 'Choose at least one recipient, CC, or distribution target.');
  assertCanSend(c, memo.routing_type, finalIds);

  const route = db.routes.find((r) => r.memo_id === id && r.kind === 'origin')!;
  const add = (uid: number, type: 'to' | 'cc' | 'distribution', hidden = false) => {
    if (db.recipients.some((r) => r.route_id === route.id && r.user_id === uid)) return;
    db.recipients.push({ id: nextId(db, 'recipients'), memo_id: id, route_id: route.id, user_id: uid, recipient_type: type, is_hidden_recipient: hidden, delivered_at: new Date().toISOString(), read_at: null, action_state: 'none' });
  };
  for (const uid of targets) add(uid, 'to');
  for (const uid of forcedCc) add(uid, 'cc');
  for (const uid of distributionIds) add(uid, 'distribution', !!distributionMembers.get(uid));

  db.distributionTargets = (db.distributionTargets ?? []).filter((target) => target.memo_id !== id);
  distributionRows.forEach((row, index) => {
    db.distributionTargets.push({ id: nextId(db, 'distributionTargets'), memo_id: id, ...row, sort_order: index });
  });

  memo.status = 'sent'; memo.sent_at = new Date().toISOString(); persist(db);
  return ok({ status: 'sent' });
});
on('post', '/memos/:id/complete', (c) => {
  const me = need(c); const id = Number(c.params.id); const route = viewerRoute(c, id);
  const v = viewAt(c.db, id, route.path, me.id);
  const open = v.notes.filter((n) => n.requires_action && n.status === 'open' && n.assigned_to === me.id).length;
  if (open) throw new HttpError(409, `Resolve ${open} pending action note(s) first.`);
  c.db.recipients.filter((r) => r.memo_id === id && r.user_id === me.id).forEach((r) => (r.action_state = 'done')); persist(c.db);
  return ok({ action_state: 'done' });
});

on('put', '/memos/:id/annotations', (c) => {
  const me = need(c); const id = Number(c.params.id); const route = viewerRoute(c, id, routeIdOf(c)); const saved: { client_id: string; id: number }[] = [];
  for (const it of c.body.items ?? []) {
    const payload = { page_number: it.page_number, tool: it.tool, geometry: it.geometry, style: it.style ?? null, z_index: it.z_index ?? 0, classification: it.classification ?? (me.is_executive ? 'executive' : 'standard') };
    let a = it.id ? c.db.annotations.find((x) => x.id === it.id && x.memo_id === id && x.author_id === me.id) : undefined;
    if (it.id && !a) throw new HttpError(404, 'Not found.');
    if (a) Object.assign(a, payload);
    else { a = { id: nextId(c.db, 'annotations'), memo_id: id, origin_route_id: route.id, author_id: me.id, visibility_scope: 'chain', ...payload }; c.db.annotations.push(a); }
    saved.push({ client_id: it.client_id, id: a.id });
  }
  persist(c.db); return ok({ saved });
});
on('delete', '/annotations/:id', (c) => {
  const me = need(c); const i = c.db.annotations.findIndex((a) => a.id === Number(c.params.id));
  if (i < 0 || c.db.annotations[i].author_id !== me.id) throw new HttpError(403, 'Forbidden.');
  c.db.annotations.splice(i, 1); persist(c.db); return noContent();
});

on('post', '/memos/:id/notes', (c) => {
  const me = need(c); const id = Number(c.params.id); const route = viewerRoute(c, id, routeIdOf(c)); const b = c.body;
  val(c, { body: 'Write a note.', page_number: 'Page is required.' });
  if (b.assigned_to && !c.db.recipients.some((r) => r.memo_id === id && r.user_id === Number(b.assigned_to))) throw new HttpError(422, 'Assignee does not have this memo.');
  const n = { id: nextId(c.db, 'notes'), memo_id: id, origin_route_id: route.id, author_id: me.id, page_number: Number(b.page_number), x: Number(b.x), y: Number(b.y), body: String(b.body), color: b.color ?? '#FDE68A',
    classification: b.classification ?? (me.is_executive ? 'executive' : 'standard'), visibility_scope: b.visibility_scope ?? 'chain', requires_action: !!b.requires_action, assigned_to: b.assigned_to ? Number(b.assigned_to) : null, status: 'open' as const };
  c.db.notes.push(n); persist(c.db); return created(n);
});
on('patch', '/notes/:id', (c) => {
  const me = need(c); const n = c.db.notes.find((x) => x.id === Number(c.params.id));
  if (!n) throw new HttpError(404, 'Not found.');
  const route = viewerRoute(c, n.memo_id, routeIdOf(c));
  if (!viewAt(c.db, n.memo_id, route.path, me.id).notes.some((x) => x.id === n.id)) throw new HttpError(404, 'Not found.');
  const b = c.body; const isAuthor = n.author_id === me.id;
  const layout = ['page_number', 'x', 'y', 'body', 'requires_action'].filter((k) => b[k] !== undefined);
  if (layout.length && !isAuthor) throw new HttpError(403, 'Only the author can edit this note.');
  for (const k of layout) (n as any)[k] = b[k];
  if (b.status) { if (!isAuthor && n.assigned_to !== me.id) throw new HttpError(403, 'Only the author or assignee can resolve.'); n.status = b.status; }
  persist(c.db); return ok(n);
});
on('post', '/notes/:id/replies', (c) => {
  const me = need(c); const n = c.db.notes.find((x) => x.id === Number(c.params.id));
  if (!n) throw new HttpError(404, 'Not found.');
  const route = viewerRoute(c, n.memo_id, routeIdOf(c));
  if (!viewAt(c.db, n.memo_id, route.path, me.id).notes.some((x) => x.id === n.id)) throw new HttpError(404, 'Not found.');
  val(c, { body: 'Write a reply.' });
  const rp = { id: nextId(c.db, 'replies'), note_id: n.id, origin_route_id: route.id, author_id: me.id, body: String(c.body.body), created_at: new Date().toISOString() };
  c.db.replies.push(rp); persist(c.db); return created(rp);
});
on('post', '/minutes', (c) => {
  const me = need(c); const id = Number(c.body.memo_id); const route = viewerRoute(c, id, routeIdOf(c));
  const b = c.body;
  const m = { 
    id: nextId(c.db, 'minutes'), 
    memo_id: id, 
    origin_route_id: route.id,
    author_id: me.id, 
    page_number: Number(b.page_number), 
    x: Number(b.x), 
    y: Number(b.y), 
    body: String(b.body), 
    color: b.color ?? '#E0E7FF',
    classification: b.classification ?? 'standard',
    created_at: new Date().toISOString()
  };
  c.db.minutes.push(m); 
  persist(c.db); 
  return created(m);
});
on('post', '/minutes/:id/replies', (c) => {
  const me = need(c); const m = (c.db.minutes ?? []).find((x) => x.id === Number(c.params.id));
  if (!m) throw new HttpError(404, 'Not found.');
  const route = viewerRoute(c, m.memo_id, routeIdOf(c));
  if (!viewAt(c.db, m.memo_id, route.path, me.id).minutes.some((x) => x.id === m.id)) throw new HttpError(404, 'Not found.');
  val(c, { body: 'Write a reply.' });
  const rp = { 
    id: nextId(c.db, 'minuteReplies'), 
    minute_id: m.id, 
    origin_route_id: route.id,
    author_id: me.id, 
    body: String(c.body.body), 
    created_at: new Date().toISOString() 
  };
  c.db.minuteReplies.push(rp);
  persist(c.db); 
  return created(rp);
});
on('post', '/memos/:id/forward', (c) => forward(c, false));
on('post', '/memos/:id/forward-preview', (c) => forward(c, true));

type OrgScope = { departmentIds: number[]; unitIds: number[] } | null;

/** Mock admins are unscoped; organization logins only see their own branch. */
function orgScope(me: DUser, db: DB): OrgScope {
  if (me.role === 'super_admin' || me.role === 'admin') return null;
  if (me.role !== 'org_account') return { departmentIds: [], unitIds: [] };

  const id = Number(me.account_scope_id ?? 0);
  if (me.account_scope_type === 'faculty') {
    const departmentIds = db.departments.filter((d) => d.faculty_id === id).map((d) => d.id);
    return { departmentIds, unitIds: db.units.filter((u) => departmentIds.includes(u.department_id)).map((u) => u.id) };
  }
  if (me.account_scope_type === 'department') {
    return { departmentIds: [id], unitIds: db.units.filter((u) => u.department_id === id).map((u) => u.id) };
  }
  if (me.account_scope_type === 'unit') {
    const unit = db.units.find((u) => u.id === id);
    return { departmentIds: unit ? [unit.department_id] : [], unitIds: unit ? [unit.id] : [] };
  }
  return { departmentIds: [], unitIds: [] };
}

const admin = (c: Ctx, only?: 'super_admin') => {
  const me = need(c);
  if (me.role === 'super_admin') return me;
  if (only) throw new HttpError(403, 'Forbidden.');
  if (me.role === 'admin' || me.role === 'org_account') return me;
  throw new HttpError(403, 'Forbidden.');
};
const orgAdmin = (c: Ctx) => {
  const me = need(c);
  if (me.role !== 'super_admin' && me.role !== 'admin') throw new HttpError(403, 'Only administrators may manage organization logins.');
  return me;
};
const loginAccount = (accountUserId: number | null | undefined, db: DB) => {
  const account = accountUserId ? db.users.find((u) => u.id === accountUserId && u.role === 'org_account') : null;
  return account ? { id: account.id, name: account.name, staff_no: account.staff_no, email: account.email, is_active: account.is_active } : null;
};
const nextUserId = (db: DB) => {
  db.seq.users ??= Math.max(0, ...db.users.map((u) => u.id));
  return nextId(db, 'users');
};
const orgNode = (db: DB, type: string, id: number) =>
  type === 'faculty' ? db.faculties.find((f) => f.id === id)
  : type === 'department' ? db.departments.find((d) => d.id === id)
  : type === 'unit' ? db.units.find((u) => u.id === id)
  : undefined;

const DEFAULT_TEMPLATE_CONFIG = {
  university_name: 'UNIVERSITY OF IBADAN, IBADAN, NIGERIA',
  header_labels: { from: 'FROM', to: 'TO', thru: 'THRU', date: 'DATE', ref: 'REF', subject: 'SUBJECT' },
  fonts: {
    department_name: { family: 'Times New Roman', size: 16, weight: 'bold', color: '#000000' },
    university_name: { family: 'Times New Roman', size: 11, weight: 'bold', color: '#000000' },
    header_labels: { family: 'Times New Roman', size: 12, weight: 'bold', color: '#000000' },
    body: { family: 'Times New Roman', size: 12, weight: 'normal', color: '#000000' },
  },
  logo_config: { position: 'top-center', size: 50 },
  custom_lines: [] as any[],
};

const templateScope = (collection: string): 'faculty' | 'department' | 'unit' | null =>
  collection === 'faculties' ? 'faculty'
  : collection === 'departments' ? 'department'
  : collection === 'units' ? 'unit'
  : null;

function templateContext(db: DB, query: Record<string, any>, me: DUser) {
  let unit = query.unit_id ? db.units.find((u) => u.id === Number(query.unit_id)) : undefined;
  let department = query.department_id
    ? db.departments.find((d) => d.id === Number(query.department_id))
    : unit ? db.departments.find((d) => d.id === unit!.department_id) : undefined;
  let faculty = query.faculty_id
    ? db.faculties.find((f) => f.id === Number(query.faculty_id))
    : department ? db.faculties.find((f) => f.id === department!.faculty_id) : undefined;

  if (!unit && !department && !faculty) {
    const scopeId = Number(me.account_scope_id ?? 0);
    if (me.account_scope_type === 'faculty') {
      faculty = db.faculties.find((f) => f.id === scopeId);
    } else if (me.account_scope_type === 'department') {
      department = db.departments.find((d) => d.id === scopeId);
      faculty = department ? db.faculties.find((f) => f.id === department!.faculty_id) : undefined;
    } else if (me.account_scope_type === 'unit') {
      unit = db.units.find((u) => u.id === scopeId);
      department = unit ? db.departments.find((d) => d.id === unit!.department_id) : undefined;
      faculty = department ? db.faculties.find((f) => f.id === department!.faculty_id) : undefined;
    } else if (me.unit_id) {
      unit = db.units.find((u) => u.id === me.unit_id);
      department = unit ? db.departments.find((d) => d.id === unit!.department_id) : undefined;
      faculty = department ? db.faculties.find((f) => f.id === department!.faculty_id) : undefined;
    }
  }

  return { unit, department, faculty };
}

function canManageTemplateMock(me: DUser, scope: 'faculty' | 'department' | 'unit', id: number, db: DB) {
  if (me.role === 'super_admin' || me.role === 'admin') return true;
  if (me.role !== 'org_account') return false;

  const ownId = Number(me.account_scope_id ?? 0);
  if (me.account_scope_type === scope && ownId === id) return true;

  if (me.account_scope_type === 'faculty') {
    if (scope === 'department') return db.departments.some((d) => d.id === id && d.faculty_id === ownId);
    if (scope === 'unit') {
      const unit = db.units.find((u) => u.id === id);
      const department = unit ? db.departments.find((d) => d.id === unit.department_id) : null;
      return department?.faculty_id === ownId;
    }
  }

  if (me.account_scope_type === 'department' && scope === 'unit') {
    return db.units.some((u) => u.id === id && u.department_id === ownId);
  }

  return false;
}

on('get', '/templates/effective', (c) => {
  const me = need(c);
  const { unit, department, faculty } = templateContext(c.db, c.query, me);
  const source = unit?.template_config ? 'unit'
    : department?.template_config ? 'department'
    : faculty?.template_config ? 'faculty'
    : 'default';
  return ok({
    template_config: unit?.template_config ?? department?.template_config ?? faculty?.template_config ?? DEFAULT_TEMPLATE_CONFIG,
    source,
  });
});
on('get', '/admin/:collection/:id/template', (c) => {
  const me = need(c);
  const scope = templateScope(c.params.collection);
  const id = Number(c.params.id);
  if (!scope) throw new HttpError(404, 'Not found.');
  if (!canManageTemplateMock(me, scope, id, c.db)) throw new HttpError(403, 'Forbidden.');

  const node = orgNode(c.db, scope, id) as { template_config?: any } | undefined;
  if (!node) throw new HttpError(404, 'Not found.');

  const { unit, department, faculty } = templateContext(c.db, scope === 'unit'
    ? { unit_id: id }
    : scope === 'department'
      ? { department_id: id }
      : { faculty_id: id }, me);

  return ok({
    template_config: node.template_config
      ?? (scope === 'department' ? faculty?.template_config : undefined)
      ?? (scope === 'unit' ? department?.template_config ?? faculty?.template_config : undefined)
      ?? (scope === 'faculty' ? faculty?.template_config : undefined)
      ?? DEFAULT_TEMPLATE_CONFIG,
    unit: unit?.id,
  });
});
on('put', '/admin/:collection/:id/template', (c) => {
  const me = need(c);
  const scope = templateScope(c.params.collection);
  const id = Number(c.params.id);
  if (!scope) throw new HttpError(404, 'Not found.');
  if (!canManageTemplateMock(me, scope, id, c.db)) throw new HttpError(403, 'Forbidden.');

  const node = orgNode(c.db, scope, id) as { template_config?: any } | undefined;
  if (!node) throw new HttpError(404, 'Not found.');

  node.template_config = c.body ?? {};
  persist(c.db);
  return ok({ template_config: node.template_config });
});

on('get', '/admin/org', (c) => {
  const me = admin(c); const s = orgScope(me, c.db);
  return ok(c.db.faculties.map((f) => ({
    ...f,
    account: loginAccount(f.account_user_id, c.db),
    departments: c.db.departments
      .filter((d) => d.faculty_id === f.id && (!s || s.departmentIds.includes(d.id)))
      .map((d) => ({
        ...d,
        account: loginAccount(d.account_user_id, c.db),
        units: c.db.units
          .filter((u) => u.department_id === d.id && (!s || s.unitIds.includes(u.id)))
          .map((u) => ({ ...u, account: loginAccount(u.account_user_id, c.db) })),
      })),
  })));
});
on('get', '/units', (c) => { need(c); return ok([...c.db.units].sort((a, b) => a.name.localeCompare(b.name)).map(({ id, name }) => ({ id, name }))); });
on('get', '/faculties', (c) => { need(c); return ok([...c.db.faculties].sort((a, b) => a.name.localeCompare(b.name)).map(({ id, name, code }) => ({ id, name, code }))); });
on('get', '/admin/users', (c) => {
  const me = admin(c); const s = orgScope(me, c.db); const q = String(c.query.q ?? '').toLowerCase();
  const rows = c.db.users
    .filter((u) => u.is_active && u.role !== 'org_account')
    .filter((u) => !s || (u.unit_id !== null && s.unitIds.includes(u.unit_id) && ['staff', 'unit_head', 'principal_officer'].includes(u.role)))
    .filter((u) => !q || u.name.toLowerCase().includes(q) || u.staff_no.toLowerCase().startsWith(q))
    .sort((a, b) => a.name.localeCompare(b.name));
  const page = Math.max(1, Number(c.query.page ?? 1));
  const perPage = Math.min(100, Math.max(1, Number(c.query.per_page ?? 20)));
  const total = rows.length;
  const start = (page - 1) * perPage;
  return ok({
    data: rows.slice(start, start + perPage).map((u) => ({ ...shape(u, c.db), is_active: u.is_active, unit: c.db.units.find((x) => x.id === u.unit_id) ?? undefined })),
    current_page: page,
    last_page: Math.max(1, Math.ceil(total / perPage)),
    per_page: perPage,
    total,
    from: total ? start + 1 : 0,
    to: Math.min(start + perPage, total),
  });
});
on('post', '/admin/org-accounts', (c) => {
  orgAdmin(c); const b = c.body ?? {};
  const type = String(b.scope_type);
  const id = Number(b.scope_id);
  const org = orgNode(c.db, type, id);
  if (!org) throw new HttpError(422, 'Choose a valid organization.');
  if (c.db.users.some((u) => u.is_active && u.account_scope_type === type && u.account_scope_id === id)) {
    throw new HttpError(422, 'This organization already has a login account.');
  }
  const password = String(b.password ?? '');
  if (password.length < 10) throw new HttpError(422, 'The password must be at least 10 characters.');
  const prefix = type === 'faculty' ? 'FAC' : type === 'department' ? 'DEPT' : 'UNIT';
  let staffNo = String(b.staff_no || `${prefix}-${id}`);
  let email = String(b.email || `${type}.${id}@ui.edu.ng`);
  let suffix = 1;
  while (c.db.users.some((u) => u.staff_no.toLowerCase() === staffNo.toLowerCase())) staffNo = `${prefix}-${id}-${++suffix}`;
  while (c.db.users.some((u) => u.email.toLowerCase() === email.toLowerCase())) email = `${type}.${id}.${++suffix}@ui.edu.ng`;
  const account: DUser = {
    id: nextUserId(c.db),
    staff_no: staffNo,
    name: String(b.name || org.name),
    email,
    password,
    role: 'org_account',
    unit_id: type === 'unit' ? id : null,
    is_executive: false,
    can_send_global_broadcast: false,
    is_active: true,
    title: `${type[0].toUpperCase()}${type.slice(1)} Account`,
    must_change_password: true,
    account_scope_type: type as DUser['account_scope_type'],
    account_scope_id: id,
  };
  c.db.users.push(account);
  (org as { account_user_id?: number | null }).account_user_id = account.id;
  persist(c.db);
  return created({ account: shape(account, c.db), message: 'Organization login created.' });
});
on('patch', '/admin/org-accounts/:id', (c) => {
  orgAdmin(c); const u = c.db.users.find((x) => x.id === Number(c.params.id) && x.role === 'org_account');
  if (!u) throw new HttpError(404, 'Not found.');
  const b = c.body ?? {};
  if (b.staff_no !== undefined) u.staff_no = String(b.staff_no);
  if (b.email !== undefined) u.email = String(b.email);
  if (b.name !== undefined) u.name = String(b.name);
  if (b.password) { u.password = String(b.password); u.must_change_password = true; }
  if (b.is_active !== undefined) u.is_active = !!b.is_active;
  persist(c.db);
  return ok({ account: shape(u, c.db) });
});
on('delete', '/admin/org-accounts/:id', (c) => {
  orgAdmin(c); const u = c.db.users.find((x) => x.id === Number(c.params.id) && x.role === 'org_account');
  if (!u) throw new HttpError(404, 'Not found.');
  u.is_active = false;
  persist(c.db);
  return noContent();
});
on('patch', '/admin/users/:id/permissions', (c) => {
  admin(c, 'super_admin'); const u = c.db.users.find((x) => x.id === Number(c.params.id));
  if (!u) throw new HttpError(404, 'Not found.');
  u.can_send_global_broadcast = !!c.body.can_send_global_broadcast; persist(c.db);
  return ok({ id: u.id, name: u.name, can_send_global_broadcast: u.can_send_global_broadcast });
});

export function dispatch(method: string, url: string, query: Record<string, any>, body: any, token: string | null): Promise<Out> | Out {
  const path = url.replace(/^.*\/api\/v1/, '');
  for (const r of routes) {
    if (r.method !== method) continue;
    const m = r.re.exec(path); if (!m) continue;
    const db = getDb(); const uid = token?.startsWith('mock-') ? Number(token.slice(5)) : 0;
    const me = db.users.find((u) => u.id === uid && u.is_active) ?? null;
    return r.h({ db, me, params: Object.fromEntries(r.keys.map((k, i) => [k, m[i + 1]])), query, body });
  }
  throw new HttpError(404, `Mock API has no route for ${method.toUpperCase()} ${path}`);
}
