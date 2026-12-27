import React from "react";
import { Brand } from "../components/Brand.jsx";
import { CredentialsForm } from "./CredentialsForm.jsx";

export function RegisterPage({ homeHref, loginHref, onAuthenticated }) {
  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="site-header">
        <div className="shell auth-header">
          <Brand href={homeHref} />
          <a className="text-button auth-header-link" href={loginHref}>Sign in</a>
        </div>
      </header>
      <main className="shell auth-layout" id="main">
        <section className="auth-content" aria-labelledby="register-title">
          <h1 id="register-title">Create an account</h1>
          <CredentialsForm mode="register" onAuthenticated={onAuthenticated} />
          <p className="auth-switch">Already have an account? <a href={loginHref}>Sign in</a></p>
        </section>
        <figure className="auth-photo">
          <img src={`${homeHref}food/register-dosa.webp`} alt="Masala dosa with sambar and chutneys on a brass thali" width="900" height="1125" decoding="async" fetchPriority="high" />
          <figcaption>Masala dosa</figcaption>
        </figure>
      </main>
    </>
  );
}
