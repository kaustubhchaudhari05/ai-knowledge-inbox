import AddContentForm from '../components/AddContentForm.jsx';

/**
 * Main page. The Saved Knowledge and Ask AI sections are added in the next
 * Phase 5 steps.
 */
export default function HomePage() {
  return (
    <div className="home">
      <section className="card" aria-labelledby="add-content-heading">
        <h2 id="add-content-heading">Add content</h2>
        <AddContentForm />
      </section>
    </div>
  );
}
