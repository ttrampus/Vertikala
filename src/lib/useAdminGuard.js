import { useCallback } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "@/lib/AuthContext";

// The database only lets a 2FA-verified admin change other people's content.
// Call the returned function before opening such an edit: it answers true when
// the admin may go ahead, otherwise it sends them to the code prompt at /admin,
// which brings them back to this page afterwards.
export function useAdminGuard() {
  const { isAdmin, isAdminVerified } = useAuth();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  return useCallback(() => {
    if (!isAdmin || isAdminVerified) return true;
    navigate(`/admin?next=${encodeURIComponent(pathname + search)}`);
    return false;
  }, [isAdmin, isAdminVerified, navigate, pathname, search]);
}

// Only a path on this site ("/x"), never "//host" or "/\\host".
export function safeNextPath(value) {
  return typeof value === "string" && /^\/(?![/\\])/.test(value) ? value : null;
}
