// Admin-only: put someone on the approved list, or take them off.
import { env, json, fail, requireUser, authAdmin, db } from '../lib/shared.mjs';
export default async (req) => {
  if (req.method !== 'POST') return fail('Use POST', 405);
  const user = await requireUser(req);
  if (!user) return fail('Please sign in again.', 401);
  if (!user.isAdmin) return fail('Only admins can manage the team.', 403);
  const body = await req.json().catch(() => ({}));
  const site = env('URL', new URL(req.url).origin);
  try {
    if (body.action === 'approve') {
      const email = String(body.email || '').trim().toLowerCase();
      const name = String(body.name || '').trim().slice(0, 120);
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail('Enter a valid email address.');
      await db('staff_access?on_conflict=email', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: { email, name, added_by: user.id } });
      // Church staff just sign in with Microsoft. Anyone else gets a link to choose a password.
      if (body.invite) {
        try { await authAdmin(`invite?redirect_to=${encodeURIComponent(site + '/')}`, { method: 'POST', body: { email, data: { full_name: name } } }); }
        catch (e) { if (/already/i.test(e.message)) return fail('They\'re approved and already have an account, so they can sign in now.', 409); throw new Error(`They're approved, but the email didn't send: ${e.message}`); }
      }
      return json({ ok: true });
    }
    if (body.action === 'remove') {
      const id = String(body.id || '');
      if (!id) { // approved, but never signed in
        const email = String(body.email || '').trim().toLowerCase();
        if (!email) return fail('Missing person.');
        if (email === String(user.email).toLowerCase()) return fail('You cannot remove yourself.');
        await db(`staff_access?email=eq.${encodeURIComponent(email)}`, { method: 'DELETE', prefer: 'return=minimal' });
        return json({ ok: true });
      }
      if (!/^[0-9a-f-]{36}$/i.test(id)) return fail('Missing person.');
      if (id === user.id) return fail('You cannot remove yourself.');
      // Off the list first: that alone shuts them out, even if a later step fails.
      const [p] = await db(`profiles?id=eq.${id}&select=email`);
      if (p && p.email) await db(`staff_access?email=eq.${encodeURIComponent(p.email.toLowerCase())}`, { method: 'DELETE', prefer: 'return=minimal' });
      await db(`destinations?assignee_id=eq.${encodeURIComponent(id)}`, { method: 'PATCH', prefer: 'return=minimal', body: { assignee_id: null } });
      await authAdmin(`admin/users/${encodeURIComponent(id)}`, { method: 'DELETE' });
      return json({ ok: true });
    }
    return fail('Unknown action.');
  } catch (e) {
    return fail(e.message || 'Something went wrong.', 500);
  }
};
export const config = { path: '/api/team' };
