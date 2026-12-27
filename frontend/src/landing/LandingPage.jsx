import React, { useRef, useState } from "react";
import { ArrowDown, ArrowRight, ArrowUpRight, CircleCheck, MessageCircle, ShoppingBag, Sparkle } from "lucide-react";
import { AccountDialog } from "../account/AccountDialog.jsx";
import { Brand } from "../components/Brand.jsx";
import { examples } from "./examples.js";

const steps = [
  { title: "Say what you’re craving", detail: "Tell Genie your dish, diet or budget.", icon: MessageCircle },
  { title: "See what fits", detail: "Look through the matches and pick a dish.", icon: ShoppingBag },
  { title: "Review and confirm", detail: "See your total and ETA before you order.", icon: CircleCheck },
];
const previewActions = ["See a match", "Review example order", "Restart example"];

function Walkthrough({ example, step, onStep, headingRef }) {
  const StepIcon = steps[step].icon;

  return (
    <section className="walkthrough" id="how-it-works" aria-labelledby="flow-title">
      <div className="shell walkthrough-grid">
        <div>
          <h2 id="flow-title" ref={headingRef} tabIndex={-1}>How Genie works</h2>
          <div className="steps" aria-label="Ordering steps">
            {steps.map(({ title, detail, icon: Icon }, index) => (
              <button key={title} type="button" className="step" aria-pressed={step === index} onClick={() => onStep(index)}>
                <span className="step-icon"><Icon size={20} aria-hidden="true" /></span>
                <span><strong>{title}</strong><small>{detail}</small></span>
              </button>
            ))}
          </div>
        </div>
        <div className="preview-stage">
          <div className="preview-window">
            <div className="preview-header">
              <span><Sparkle size={17} fill="currentColor" aria-hidden="true" /> Genie</span>
              <span>Example order</span>
            </div>
            <div className="preview-content" aria-live="polite">
              <p className="preview-prompt">{example.prompt}</p>
              <div className="preview-reply" key={`${example.image}-${step}`}>
                {step === 0 && <p>I’ll look for dishes within your budget.</p>}
                {step > 0 && <p>{step === 1 ? "Here’s a match for your budget." : "Here’s what you’d review before ordering."}</p>}
                {step === 0 ? (
                  <div className="preview-search"><StepIcon size={17} aria-hidden="true" /> Search menus</div>
                ) : (
                  <div className="preview-item">
                    <img alt="" width="46" height="46" decoding="async" src={`${import.meta.env.BASE_URL}food/${example.image}.webp`} />
                    <span><strong>{example.dish}</strong><small>{example.description}</small></span>
                    <strong>₹{example.price}</strong>
                  </div>
                )}
                {step === 2 && (
                  <dl className="preview-totals">
                    <div><dt>Example total</dt><dd>₹{example.price + 25}</dd></div>
                    <div><dt>Estimated delivery</dt><dd>30 min</dd></div>
                  </dl>
                )}
              </div>
            </div>
            <button type="button" className="preview-next" onClick={() => onStep((step + 1) % previewActions.length)}>
              {previewActions[step]}
              {step < 2 && <ArrowRight size={16} aria-hidden="true" />}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

export function LandingPage({ account, setAccount, registerHref, loginHref, chatHref, restaurantsHref }) {
  const [example, setExample] = useState(examples[0]);
  const [step, setStep] = useState(0);
  const [dialogOpen, setDialogOpen] = useState(false);
  const walkthroughHeading = useRef(null);
  const accountTrigger = useRef(null);

  function openExample(nextExample) {
    setExample(nextExample);
    setStep(0);
    walkthroughHeading.current.focus({ preventScroll: true });
    walkthroughHeading.current.closest("section").scrollIntoView({ block: "start" });
  }

  function openAccount(event) {
    accountTrigger.current = event.currentTarget;
    setDialogOpen(true);
  }

  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="site-header" id="top">
        <div className="shell header-inner">
          <Brand />
          <nav className="main-nav" aria-label="Main navigation">
            <a href={restaurantsHref}>Restaurants</a>
            <a href="#explore">Explore</a>
            <a href="#how-it-works">How it works</a>
          </nav>
          <div className="header-actions">
            {account ? (
              <button type="button" className="text-button sign-in" onClick={openAccount} autoFocus>Account</button>
            ) : (
              <a className="text-button sign-in" href={loginHref}>Sign in</a>
            )}
            {account ? (
              <a className="button button-dark header-cta" href={chatHref}>Open Genie</a>
            ) : (
              <a className="button button-dark header-cta" href="#how-it-works">Try Genie</a>
            )}
          </div>
        </div>
      </header>

      <main id="main">
        <section className="shell hero" aria-labelledby="hero-title">
          <div className="hero-copy">
            <div className="eyebrow"><span aria-hidden="true" /> Food ordering by chat</div>
            <h1 id="hero-title">Good food.<br /><em>Just ask.</em></h1>
            <p>Tell Genie what you’re craving. Pick a dish and review your order before you confirm.</p>
            <div className="hero-actions">
              {account ? (
                <>
                  <a className="button button-lime" href={chatHref}>Open Genie <ArrowUpRight size={19} aria-hidden="true" /></a>
                  <button className="text-button text-link" type="button" onClick={() => openExample(examples[0])}>Try an example</button>
                </>
              ) : (
                <>
                  <button className="button button-lime" type="button" onClick={() => openExample(examples[0])}>Try an example <ArrowUpRight size={19} aria-hidden="true" /></button>
                  <a className="text-button text-link" href="#explore">Explore dishes <ArrowDown size={17} aria-hidden="true" /></a>
                </>
              )}
            </div>
          </div>
          <figure className="hero-visual">
            <picture>
              <source media="(max-width: 720px)" srcSet={`${import.meta.env.BASE_URL}food/biryani-small.webp`} />
              <img src={`${import.meta.env.BASE_URL}food/biryani.webp`} alt="Hyderabadi biryani with saffron rice, herbs and lime" width="1100" height="733" fetchPriority="high" />
            </picture>
            <figcaption>Hyderabadi biryani</figcaption>
          </figure>
        </section>

        <section className="shell explore" id="explore" aria-labelledby="explore-title">
          <div className="section-heading">
            <h2 id="explore-title">What sounds good?</h2>
            <span>Pick a craving to try in Genie</span>
          </div>
          <div className="food-grid">
            {examples.map((item) => (
              <button type="button" className="food-card" key={item.image} onClick={() => openExample(item)}>
                <span className={`food-photo food-photo-${item.image}`}>
                  <img alt="" width="384" height="550" loading="lazy" decoding="async" src={`${import.meta.env.BASE_URL}food/${item.image}.webp`} />
                </span>
                <span className="food-label">{item.label}<ArrowUpRight size={19} aria-hidden="true" /></span>
              </button>
            ))}
          </div>
        </section>

        <Walkthrough example={example} step={step} onStep={setStep} headingRef={walkthroughHeading} />

        <section className="shell closing-section" aria-labelledby="closing-title">
          <div className="closing">
            <div>
              <h2 id="closing-title">Ready when<br /><em>you’re hungry.</em></h2>
              {account ? (
                <a className="button button-lime" href={chatHref}>Start chatting <ArrowUpRight size={19} aria-hidden="true" /></a>
              ) : (
                <a className="button button-lime" href={registerHref}>Create an account</a>
              )}
            </div>
            <Sparkle className="closing-mark" strokeWidth={0.42} aria-hidden="true" />
          </div>
        </section>
      </main>

      <footer className="shell footer">
        <Brand />
        <nav aria-label="Footer navigation">
          <a href={restaurantsHref}>Restaurants</a>
          <a href="#explore">Explore</a>
          <a href="#how-it-works">How it works</a>
          <a href="#top">Back to top</a>
        </nav>
      </footer>

      <AccountDialog open={dialogOpen} setOpen={setDialogOpen} account={account} setAccount={setAccount} trigger={accountTrigger} registerHref={registerHref} chatHref={chatHref} restaurantsHref={restaurantsHref} />
    </>
  );
}
