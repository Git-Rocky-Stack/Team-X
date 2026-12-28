/** Four socket-cap screws, one per corner. The plate's padding keeps content clear of them. */
export function Screws() {
  return (
    <>
      <span aria-hidden="true" className="screw screw-tl" />
      <span aria-hidden="true" className="screw screw-tr" />
      <span aria-hidden="true" className="screw screw-bl" />
      <span aria-hidden="true" className="screw screw-br" />
    </>
  );
}
