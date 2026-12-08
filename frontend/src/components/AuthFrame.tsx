import { BrandLogo } from "./BrandLogo";
import React from "react";

export function AuthFrame({ title, subtitle, children }: { title: string; subtitle: string; children?: React.ReactNode }) {
  return (
    <main className="auth-shell">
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
