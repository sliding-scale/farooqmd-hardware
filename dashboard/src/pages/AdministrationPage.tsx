import { SlideTable } from "../components/SlideTable";
import { api, useMutation, useQuery } from "../lib/localApi";
import { Pencil, Trash2, X } from "lucide-react";
import { useEffect, useState } from "react";
import type { Id } from "../../../backend/convex/_generated/dataModel";
import { errorMessage } from "./sales/format";
import { Select } from "../components/Select";

type Role = "admin" | "worker";

type UserForm = {
  id?: Id<"users">;
  name: string;
  email: string;
  role: Role;
};

type UserDraft = UserForm & { password: string };

export function AdministrationPage() {
  const users = useQuery(api.users.list);
  const create = useMutation(api.users.create);
  const update = useMutation(api.users.update);
  const remove = useMutation(api.users.remove);
  const [form, setForm] = useState<UserForm | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("admin");
  const [error, setError] = useState("");
  const [banner, setBanner] = useState("");
  const [saving, setSaving] = useState(false);
  const [pendingAdmin, setPendingAdmin] = useState<{ name: string; currentName: string; save: () => Promise<void> } | null>(
    null,
  );
  const [pendingDelete, setPendingDelete] = useState<{ id: Id<"users">; name: string } | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!form && !pendingAdmin && !pendingDelete) return;
    function onKey(event: KeyboardEvent) {
      if (event.key !== "Escape" || saving || deleting) return;
      setForm(null);
      setPendingAdmin(null);
      setPendingDelete(null);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [form, pendingAdmin, pendingDelete, saving, deleting]);

  const rows = [...(users ?? [])].sort((a, b) => {
    if (a.role !== b.role) return a.role === "admin" ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  const admin = rows.find((user) => user.role === "admin");
  const loading = users === undefined;

  function openForm(next: UserForm | null) {
    setError("");
    setName(next?.name ?? "");
    setEmail(next?.email ?? "");
    setPassword("");
    setRole(next?.role ?? (admin ? "worker" : "admin"));
    setForm(next);
  }

  async function saveUser(next: UserDraft) {
    const payload = {
      name: next.name,
      email: next.email,
      role: next.role,
      ...(next.password ? { password: next.password } : {}),
    };
    if (next.id) await update({ id: next.id, ...payload });
    else await create(payload);
  }

  function requestSave() {
    if (!form) return;
    const trimmed = name.trim();
    const normalized = email.trim().toLowerCase();
    if (!trimmed) {
      setError("Enter a name.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
      setError("Enter a valid email.");
      return;
    }
    if (!form.id && password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (form.id && password && password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    const next = { id: form.id, name: trimmed, email: normalized, role, password };
    const otherAdmin = rows.find((user) => user.role === "admin" && user._id !== form.id);
    if (role === "admin" && otherAdmin) {
      setPendingAdmin({
        name: trimmed,
        currentName: otherAdmin.name,
        save: async () => {
          await saveUser(next);
          setForm(null);
        },
      });
      return;
    }
    void commitForm(next);
  }

  async function commitForm(next: UserDraft) {
    setSaving(true);
    setError("");
    try {
      await saveUser(next);
      setForm(null);
      setBanner("");
    } catch (caught) {
      setError(errorMessage(caught, "Could not save this user."));
    } finally {
      setSaving(false);
    }
  }

  function requestRole(user: { _id: Id<"users">; name: string; email: string; role: Role }, nextRole: Role) {
    if (nextRole === user.role) return;
    const save = async () => {
      await update({ id: user._id, name: user.name, email: user.email, role: nextRole });
    };
    if (nextRole === "admin" && admin && admin._id !== user._id) {
      setPendingAdmin({
        name: user.name,
        currentName: admin.name,
        save,
      });
      return;
    }
    void runRole(save);
  }

  async function runRole(save: () => Promise<void>) {
    setSaving(true);
    setBanner("");
    try {
      await save();
    } catch (caught) {
      setBanner(errorMessage(caught, "Could not change this role."));
    } finally {
      setSaving(false);
    }
  }

  async function confirmAdmin() {
    if (!pendingAdmin) return;
    setSaving(true);
    setError("");
    setBanner("");
    try {
      await pendingAdmin.save();
      setPendingAdmin(null);
      setForm(null);
    } catch (caught) {
      const message = errorMessage(caught, "Could not change the admin.");
      if (form) setError(message);
      else setBanner(message);
      setPendingAdmin(null);
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    setDeleting(true);
    setDeleteError("");
    try {
      await remove({ id: pendingDelete.id });
      setPendingDelete(null);
    } catch (caught) {
      setDeleteError(errorMessage(caught, "Could not remove this user."));
    } finally {
      setDeleting(false);
    }
  }

  const roleLocked = Boolean(form && !form.id && !admin) || Boolean(form?.id && admin?._id === form.id);

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Administration</h1>
          <p className="mt-1 text-sm text-slate-500">
            Add the people who can sign in. One person is the admin. Everyone else is a worker.
          </p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => openForm({ name: "", email: "", role: admin ? "worker" : "admin" })}
          className="shrink-0 rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
        >
          Add user
        </button>
      </div>

      <p className="mt-3 text-sm text-slate-500">
        {admin
          ? `${admin.name} is the admin. Choosing Admin for someone else makes ${admin.name} a worker.`
          : "The first person you add is the admin."}
      </p>
      {banner ? <p className="mt-3 text-sm text-rose-600">{banner}</p> : null}

      <div className="mt-5 overflow-hidden rounded-2xl border border-slate-200">
        <SlideTable>
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-slate-50 text-left text-xs text-slate-500">
            <tr>
              <th className="px-4 py-3 font-medium">Name</th>
              <th className="px-4 py-3 font-medium">Email</th>
              <th className="px-4 py-3 font-medium">Role</th>
              <th className="px-4 py-3 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={4} className="px-4 py-10 text-center text-slate-500">
                  Loading users...
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={4} className="px-4 py-10 text-center text-slate-500">
                  No users yet. Add the admin first.
                </td>
              </tr>
            ) : (
              rows.map((user) => (
                <tr key={user._id} className="border-t border-slate-100">
                  <td className="px-4 py-3 font-medium text-slate-800">{user.name}</td>
                  <td className="px-4 py-3 text-slate-600">{user.email}</td>
                  <td className="px-4 py-3">
                    <Select
                      aria-label={`Role for ${user.name}`}
                      value={user.role}
                      disabled={saving || user.role === "admin"}
                      title={user.role === "admin" ? "Make someone else the admin to change this." : undefined}
                      onChange={(event) => requestRole(user, event.target.value as Role)}
                      className="h-9 rounded-lg border border-slate-200 bg-white px-2.5 text-sm text-slate-700 disabled:bg-slate-50 disabled:text-slate-500"
                    >
                      <option value="admin">Admin</option>
                      <option value="worker">Worker</option>
                    </Select>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-1">
                      <button
                        type="button"
                        aria-label={`Edit ${user.name}`}
                        onClick={() => openForm({ id: user._id, name: user.name, email: user.email, role: user.role })}
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
                      >
                        <Pencil className="size-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove ${user.name}`}
                        title={user.role === "admin" ? "Make someone else the admin before removing this person." : undefined}
                        onClick={() => {
                          if (user.role === "admin") {
                            setBanner("The admin stays on the list. Make someone else the admin first.");
                            return;
                          }
                          setDeleteError("");
                          setPendingDelete({ id: user._id, name: user.name });
                        }}
                        className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50"
                      >
                        <Trash2 className="size-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        </SlideTable>
      </div>

      {form ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="user-form-title"
            className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl"
          >
            <div className="flex items-start justify-between gap-4">
              <h2 id="user-form-title" className="text-lg font-semibold text-slate-900">
                {form.id ? "Edit user" : "Add user"}
              </h2>
              <button
                type="button"
                aria-label="Close"
                disabled={saving}
                onClick={() => setForm(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="size-5" />
              </button>
            </div>
            <label className="mt-4 block text-sm font-medium text-slate-800">
              Name
              <input
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Person's name"
                className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm outline-none placeholder:text-slate-400 focus:border-blue-400"
              />
            </label>
            <label className="mt-4 block text-sm font-medium text-slate-800">
              Email
              <input
                type="email"
                autoComplete="off"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="name@shop.com"
                className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm outline-none placeholder:text-slate-400 focus:border-blue-400"
              />
            </label>
            <label className="mt-4 block text-sm font-medium text-slate-800">
              Password
              <input
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder={form.id ? "Leave blank to keep the current password" : "At least 8 characters"}
                className="mt-1 h-10 w-full rounded-lg border border-slate-200 px-3 text-sm outline-none placeholder:text-slate-400 focus:border-blue-400"
              />
            </label>
            <label className="mt-4 block text-sm font-medium text-slate-800">
              Role
              <Select
                aria-label="Role"
                value={role}
                disabled={roleLocked}
                onChange={(event) => setRole(event.target.value as Role)}
                className="mt-1 h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 disabled:bg-slate-50"
              >
                <option value="admin">Admin</option>
                <option value="worker">Worker</option>
              </Select>
            </label>
            {roleLocked ? (
              <p className="mt-2 text-sm text-slate-500">
                {form.id ? "Make someone else the admin before changing this role." : "This person will be the admin."}
              </p>
            ) : null}
            {error ? <p className="mt-3 text-sm text-rose-600">{error}</p> : null}
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setForm(null)}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={requestSave}
                className="rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
              >
                {saving ? "Saving..." : "Save"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {pendingAdmin ? (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/40 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="change-admin-title"
            className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl"
          >
            <h2 id="change-admin-title" className="text-lg font-semibold text-slate-900">
              Make {pendingAdmin.name} the admin?
            </h2>
            <p className="mt-2 text-sm text-slate-500">
              {pendingAdmin.currentName} is the admin now. {pendingAdmin.currentName} will become a worker.
            </p>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                disabled={saving}
                onClick={() => setPendingAdmin(null)}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void confirmAdmin()}
                className="rounded-lg bg-blue-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-60"
              >
                {saving ? "Saving..." : "Make admin"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {pendingDelete ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-user-title"
            className="w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl"
          >
            <h2 id="delete-user-title" className="text-lg font-semibold text-slate-900">
              Remove {pendingDelete.name}?
            </h2>
            <p className="mt-2 text-sm text-slate-500">This takes them off the user list.</p>
            {deleteError ? <p className="mt-3 text-sm text-rose-600">{deleteError}</p> : null}
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setPendingDelete(null)}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void confirmDelete()}
                className="rounded-lg bg-rose-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {deleting ? "Removing..." : "Remove"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
