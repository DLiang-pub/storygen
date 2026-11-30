type Draft = { title: string; want?: string; synopsis?: string; pages: Array<{ title: string; text: string }> };

export function StoryReview({ draft, nightMode, busy, canSimplify, message, error, onApprove, onSimplify, onRefresh, onBack }: {
  draft: Draft; nightMode: boolean; busy: boolean; canSimplify: boolean; message: string; error: string;
  onApprove: () => void; onSimplify: () => void; onRefresh: () => void; onBack: () => void;
}) {
  return <main className={`making-screen review-screen ${nightMode ? "night-mode" : ""}`}>
    <section className="making-card review-card" aria-labelledby="review-title" aria-busy={busy}>
      <p className="eyebrow">For you to review</p>
      <h1 id="review-title">{draft.title}</h1>
      <p className="review-intro">The story is written. Pictures and narration will wait for your approval.</p>
      <div className="review-plot"><h2>Sam’s goal</h2><p>{draft.want}</p><h2>The whole plot</h2><p>{draft.synopsis}</p></div>
      <details className="review-pages"><summary>Read all nine pages</summary>{draft.pages.map((page, index) => <section key={index}><h3>{index + 1}. {page.title}</h3><p>{page.text}</p></section>)}</details>
      {message ? <p role="status">{message}</p> : null}
      {error ? <div className="generation-error" role="alert"><p>{error}</p><button type="button" className="text-button" onClick={onRefresh} disabled={busy}>Check latest draft</button></div> : null}
      <div className="review-actions">
        <button type="button" className="primary-button" onClick={onApprove} disabled={busy}>{busy ? "Saving your choice…" : "Make pictures and narration"}</button>
        {canSimplify ? <><button type="button" className="secondary-button" onClick={onSimplify} disabled={busy}>Make it simpler</button><p className="review-cost">One text rewrite, keeping the same goal and choices. This uses API credits; no pictures or narration are made yet.</p></> : <p className="review-cost">The simpler version has been requested. You can approve this draft or return to the studio.</p>}
        <button type="button" className="text-button" onClick={onBack} disabled={busy}>Back to studio — keep this draft</button>
      </div>
    </section>
  </main>;
}
