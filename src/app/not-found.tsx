"use client";
import { recoveryDesk } from "@/lib/sports";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Shell } from "@/components/ui";
import AdminOnly from "@/components/admin-only";
export default function NotFound() {
  const desk = recoveryDesk(usePathname());
  return (
    <Shell active="missing" {...desk}>
      <div className="fatal">
        <h1>That page isn’t on the board.</h1>
        <p>
          The link may be old or mistyped. Published picks and records are never
          removed, so try one of these instead.
        </p>
        <div className="fatal-actions">
          <Link className="primary" href={desk.home}>
            {desk.label} desk
          </Link>
          <Link className="text-link" href="/">
            Home →
          </Link>
          <AdminOnly>
            <Link className="text-link" href="/history">
              Records →
            </Link>
          </AdminOnly>
        </div>
      </div>
    </Shell>
  );
}
