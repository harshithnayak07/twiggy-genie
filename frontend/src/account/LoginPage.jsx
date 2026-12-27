import React from "react";
import { Brand } from "../components/Brand.jsx";
import { CredentialsForm } from "./CredentialsForm.jsx";

export function LoginPage({ homeHref, registerHref, onAuthenticated }) {
  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="site-header">
        <div className="shell auth-header">
          <Brand href={homeHref} />
          <a className="text-button auth-header-link" href={registerHref}>Create account</a>
        </div>
      </header>
      <main className="shell auth-layout" id="main">
        <section className="auth-content" aria-labelledby="login-title">
          <h1 id="login-title">Welcome back</h1>
          <CredentialsForm mode="login" onAuthenticated={onAuthenticated} />
          <p className="auth-switch">New to Twiggy Genie? <a href={registerHref}>Create an account</a></p>
        </section>
        <figure className="auth-photo login-photo">
          <img src={`${homeHref}food/biryani.webp`} alt="Hyderabadi biryani with saffron rice, herbs and lime" width="1100" height="733" decoding="async" fetchPriority="high" />
          <figcaption>Hyderabadi biryani</figcaption>
        </figure>
      </main>
    </>
  );
}
