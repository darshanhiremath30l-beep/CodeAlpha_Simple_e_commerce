const fs = require("node:fs");
const path = require("node:path");
const { parse } = require("csv-parse/sync");
const env = require("../config/env");
const { transaction } = require("../config/db");
const { initializeDatabase } = require("./init");

const CATEGORIES = [
  {
    slug: "electronics",
    name: "Electronics",
    description: "Audio, wearables, mobile tech and smart gadgets",
    coverImage: "/product-images/Electronics/headphones/17743820_1.jpg",
  },
  {
    slug: "fashion",
    name: "Fashion",
    description: "Everyday clothing, ethnic wear and footwear",
    coverImage: "/product-images/WomensClothing/dresses/21664722_1.jpg",
  },
  {
    slug: "accessories",
    name: "Accessories",
    description: "Bags, wallets, watches, eyewear and jewellery",
    coverImage: "/product-images/BagsAndWallets/backpacks/1376949_1.jpg",
  },
  {
    slug: "beauty",
    name: "Beauty",
    description: "Skincare, haircare, fragrance and self-care",
    coverImage: null,
  },
  {
    slug: "home",
    name: "Home & Living",
    description: "Bedding, furniture and décor for your space",
    coverImage: null,
  },
  {
    slug: "sports",
    name: "Sports & Fitness",
    description: "Gear for training, yoga and the outdoors",
    coverImage: "/product-images/SportsAndFitness/yoga-mats/18601682_1.jpg",
  },
];

const GROUP_TO_CATEGORY = {
  Electronics: "electronics",
  WomensClothing: "fashion",
  MensClothing: "fashion",
  UnisexClothing: "fashion",
  Footwear: "fashion",
  BagsAndWallets: "accessories",
  WatchesAndEyewear: "accessories",
  FashionAccessories: "accessories",
  Jewelry: "accessories",
  BeautyAndPersonalCare: "beauty",
  HomeAndLiving: "home",
  SportsAndFitness: "sports",
};

const FEATURED_PRODUCT_IDS = new Set([
  "17743820", // NOISE Wireless Earbuds (electronics)
  "19219056", // BLAUPUNKT BH51 Wireless Earphones (electronics)
  "21664722", // Colourblocked A-Line Cotton Maxi Dress (fashion)
  "17745816", // Lancer Running Shoes (fashion)
  "1376949",  // Backpack (accessories)
  "17609480", // IDEE UV Sunglasses (accessories)
  "18602872", // King Bedsheet Set (home)
  "18601682", // BOLDFIT Yoga Mat (sports)
]);

function parseUsdPrice(raw) {
  const num = Number.parseFloat(String(raw || "").replace(/[^0-9.]/g, ""));
  return Number.isFinite(num) && num > 0 ? num : null;
}

function toInr(usd) {
  return Math.max(199, Math.round((usd * 85) / 10) * 10 - 1);
}

function slugify(text, suffix) {
  const base = String(text || "product")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 64);
  return `${base || "product"}-${suffix}`;
}

function formatSubcategory(sub) {
  return String(sub || "")
    .split("-")
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(" ");
}

function parseDetails(rawJson) {
  if (!rawJson) return "";
  try {
    const obj = JSON.parse(rawJson);
    return String(obj.description || "").replace(/\s+/g, " ").trim();
  } catch (_) {
    return "";
  }
}

function findLocalImages(datasetRoot, row) {
  const dir = path.join(datasetRoot, row.category_group, row.subcategory);
  if (!fs.existsSync(dir)) return [];
  const prefix = `${row.product_id}_`;
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.startsWith(prefix) && /\.(jpe?g|png|webp)$/i.test(f))
    .sort((a, b) => {
      const numA = Number.parseInt(a.slice(prefix.length), 10) || 0;
      const numB = Number.parseInt(b.slice(prefix.length), 10) || 0;
      return numA - numB;
    });

  return files.map((f) => `/product-images/${row.category_group}/${row.subcategory}/${f}`);
}

function seedFromDataset() {
  const db = initializeDatabase();
  const datasetRoot = path.join(env.projectRoot, "product-images-main", "product-images-main");
  const csvPath = path.join(datasetRoot, "product_datasets.csv");

  if (!fs.existsSync(csvPath)) {
    throw new Error(`Dataset CSV not found at ${csvPath}`);
  }

  const csvRaw = fs.readFileSync(csvPath, "utf8");
  const rows = parse(csvRaw, { columns: true, skip_empty_lines: true });

  const categoryCounts = new Map();
  const categoryFirstImage = new Map();
  const seenIds = new Set();
  const productsToInsert = [];

  for (const row of rows) {
    const categorySlug = GROUP_TO_CATEGORY[row.category_group];
    if (!categorySlug) continue;
    if (seenIds.has(row.product_id)) continue;

    const imagePaths = findLocalImages(datasetRoot, row);
    if (!imagePaths.length) continue;

    seenIds.add(row.product_id);
    const currentCount = categoryCounts.get(categorySlug) || 0;
    categoryCounts.set(categorySlug, currentCount + 1);

    const primaryImage = imagePaths[0];
    if (!categoryFirstImage.has(categorySlug)) {
      categoryFirstImage.set(categorySlug, primaryImage);
    }

    const brand = String(row.title || "").trim();
    const shortDesc = String(row.product_description || "").trim();
    const name = shortDesc
      ? brand && !shortDesc.toLowerCase().startsWith(brand.toLowerCase())
        ? `${brand} ${shortDesc}`
        : shortDesc
      : `${brand} ${formatSubcategory(row.subcategory)}`.trim();

    const finalUsd = parseUsdPrice(row.final_price) ?? parseUsdPrice(row.initial_price) ?? 15;
    const initialUsd = parseUsdPrice(row.initial_price);
    const price = toInr(finalUsd);
    let originalPrice = initialUsd && initialUsd > finalUsd ? toInr(initialUsd) : null;
    const discountPct = Number.parseInt(row.discount || "0", 10);
    if (!originalPrice && discountPct >= 10 && discountPct <= 85) {
      originalPrice = Math.round(price / (1 - discountPct / 100) / 10) * 10 - 1;
    }

    const ratingRaw = Number.parseFloat(row.rating || "0");
    const rating = Number.isFinite(ratingRaw) && ratingRaw > 0 ? Math.min(5, Math.round(ratingRaw * 10) / 10) : 4.2;
    const reviewCount = Math.max(1, Number.parseInt(row.ratings_count || "0", 10) || 12);
    const detailText = parseDetails(row.product_details);
    const subLabel = formatSubcategory(row.subcategory);
    const description = detailText || `${name}. Category: ${subLabel}.`;

    const isFeatured = FEATURED_PRODUCT_IDS.has(String(row.product_id)) || currentCount === 0 ? 1 : 0;
    const badge = isFeatured
      ? discountPct >= 50
        ? "Sale"
        : rating >= 4.4
          ? "Bestseller"
          : "New"
      : discountPct >= 60
        ? "Sale"
        : null;

    const numericSeed = Number.parseInt(row.product_id, 10) || currentCount + 1;
    const stock = 8 + (numericSeed % 58);

    productsToInsert.push({
      categorySlug,
      name: name.slice(0, 180),
      slug: slugify(name, row.product_id),
      description,
      price,
      originalPrice,
      rating,
      reviewCount,
      stock,
      isFeatured,
      badge,
      imageUrl: primaryImage,
      imagesJson: JSON.stringify(imagePaths),
    });
  }

  transaction((txDb) => {
    const upsertCat = txDb.prepare(
      `INSERT INTO categories (slug, name, description, image_url)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(slug) DO UPDATE SET
         name = excluded.name,
         description = excluded.description,
         image_url = excluded.image_url,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
    );

    const categoryIdBySlug = new Map();
    for (const cat of CATEGORIES) {
      const cover = cat.coverImage || categoryFirstImage.get(cat.slug) || null;
      upsertCat.run(cat.slug, cat.name, cat.description, cover);
      const saved = txDb.prepare("SELECT id FROM categories WHERE slug = ?").get(cat.slug);
      categoryIdBySlug.set(cat.slug, saved.id);
    }

    const upsertProd = txDb.prepare(
      `INSERT INTO products (
         category_id, name, slug, description, price, original_price,
         rating, review_count, stock, is_featured, badge, image_url, images_json, is_active
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
       ON CONFLICT(slug) DO UPDATE SET
         category_id = excluded.category_id,
         name = excluded.name,
         description = excluded.description,
         price = excluded.price,
         original_price = excluded.original_price,
         rating = excluded.rating,
         review_count = excluded.review_count,
         is_featured = excluded.is_featured,
         badge = excluded.badge,
         image_url = excluded.image_url,
         images_json = excluded.images_json,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
    );

    for (const item of productsToInsert) {
      upsertProd.run(
        categoryIdBySlug.get(item.categorySlug),
        item.name,
        item.slug,
        item.description,
        item.price,
        item.originalPrice,
        item.rating,
        item.reviewCount,
        item.stock,
        item.isFeatured,
        item.badge,
        item.imageUrl,
        item.imagesJson
      );
    }
  });

  return {
    categoriesCount: CATEGORIES.length,
    productsSeeded: productsToInsert.length,
    breakdown: Object.fromEntries(categoryCounts),
  };
}

if (require.main === module) {
  const summary = seedFromDataset();
  console.log("Seeded NovaCart SQLite database from product-images-main:", summary);
}

module.exports = { seedFromDataset };
