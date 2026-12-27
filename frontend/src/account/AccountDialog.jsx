import React, { useRef } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { CredentialsForm } from "./CredentialsForm.jsx";

// Adapted from the shadcn Dialog in the 21st.dev catalog.
export function AccountDialog({ open, setOpen, account, setAccount, trigger, registerHref, chatHref, restaurantsHref }) {
  const chatLink = useRef(null);

  function updateAccount(nextAccount) {
    setAccount(nextAccount);
    setOpen(false);
  }

  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="dialog-content" onOpenAutoFocus={(event) => {
          if (!account) return;
          event.preventDefault();
          chatLink.current?.focus();
        }} onCloseAutoFocus={(event) => {
          event.preventDefault();
          const opener = trigger.current?.isConnected ? trigger.current : document.querySelector(".sign-in");
          opener?.focus();
        }}>
          <Dialog.Title>{account ? "Your account" : "Sign in"}</Dialog.Title>
          <Dialog.Description>{account ? account.email : "Use your Twiggy Genie account."}</Dialog.Description>
          {account ? (
            <div className="account-actions">
              <a ref={chatLink} className="button button-dark" href={chatHref}>Open Genie</a>
              {restaurantsHref && <a className="text-button account-browse" href={restaurantsHref}>Browse restaurants</a>}
              <button type="button" className="text-button account-signout" onClick={() => updateAccount(null)}>Sign out</button>
            </div>
          ) : (
            <>
              <CredentialsForm mode="login" onAuthenticated={updateAccount} />
              <a className="text-button account-switch" href={registerHref}>Create an account</a>
            </>
          )}
          <Dialog.Close className="dialog-close" aria-label="Close"><X size={20} aria-hidden="true" /></Dialog.Close>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
