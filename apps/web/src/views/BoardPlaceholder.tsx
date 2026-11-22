export function BoardPlaceholder({ projectName }: { projectName?: string }) {
  return (
    <section className="board-placeholder" aria-label="Board mode">
      <div className="board-placeholder-card">
        <h2>Board coming in task 1.5</h2>
        <p>
          {projectName
            ? `The Board view for ${projectName} will live here.`
            : "The Board view will live here."}
        </p>
      </div>
    </section>
  );
}
