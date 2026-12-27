import { BrandLogo } from "./BrandLogo";
import React from "react";

export function AuthFrame({ title, subtitle, pending, children }: { title: string; subtitle: string; pending?: boolean; children?: React.ReactNode }) {
  return (
    <main className={`auth-shell${pending ? " auth-pending" : ""}`}>
      <section className="auth-card">
        <header className="auth-heading">
          <BrandLogo className="app-logo app-logo-auth" label="ARMM" />
          <h1>{title}</h1>
          <p>{subtitle}</p>
        </header>
        {children}
      </section>
    </main>
  );
}
