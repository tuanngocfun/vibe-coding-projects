import Link from "next/link";

export default function NotFound() {
  return (
    <section className="shell page-hero">
      <p className="eyebrow">404 / route not found</p>
      <h1 className="page-title">This harness route ends here.</h1>
      <p className="lede">
        The page may have moved, or the product reference is not part of this study.
      </p>
      <Link className="button" href="/">
        Return to the atlas
      </Link>
    </section>
  );
}
