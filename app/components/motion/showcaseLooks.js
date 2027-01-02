// Shoot photos used in the collection showcase. `product` finds the product by name.
// Products without a photo here use their own first product photo.
const LOOKS = [
  { src: "/images/shoot2.jpeg", product: /dual rose/i },
  { src: "/images/shoot7.jpeg", product: /infinite bloom/i },
  { src: "/images/shoot3.jpeg", product: /dual rose/i },
  { src: "/images/shoot1.jpeg", product: /infinite bloom/i },
  { src: "/images/shoot5.jpeg", product: /dual rose/i },
  { src: "/images/shoot4.jpeg", product: /infinite bloom/i },
];

const MAX_PIECES = 12;

// Uploaded originals can be over 2 MB. Cloudinary sends a small version when asked in the link.
function smallPhoto(url) {
  if (!url.includes("res.cloudinary.com")) return url;
  return url.replace("/upload/", "/upload/c_limit,w_800,q_auto,f_auto/");
}

export function getShowcasePieces(products) {
  const fromLooks = LOOKS.map((look) => ({
    src: look.src,
    product: products.find((p) => look.product.test(p.name)),
  })).filter((piece) => piece.product);

  const shown = new Set(fromLooks.map((piece) => piece.product._id));
  const others = products
    .filter((p) => !shown.has(p._id) && p.images?.[0])
    .map((p) => ({ src: smallPhoto(p.images[0]), product: p }));

  // New products come first, so they are never cut off by the limit.
  return [...others, ...fromLooks].slice(0, MAX_PIECES);
}
