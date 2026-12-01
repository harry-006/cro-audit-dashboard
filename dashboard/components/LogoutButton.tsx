'use client';

export function LogoutButton() {
  async function logout() {
    await fetch('/api/logout', { method: 'POST' }).catch(() => null);
    // A full load, so nothing from the signed-in screens stays in memory.
    window.location.assign('/login');
  }
  return (
    <button type="button" className="nav__link" onClick={logout}>
      Log out
    </button>
  );
}
