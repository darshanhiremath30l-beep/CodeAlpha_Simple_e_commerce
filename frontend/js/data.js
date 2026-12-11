/**
 * NovaCart - Centralized product & category data
 * ------------------------------------------------------------
 * Temporary local data source used until the Django REST
 * Framework backend is connected. Field names are chosen to
 * map cleanly to future Django model / serializer fields.
 *
 * Images: local product photos from product-images-main.
 */
(function () {
  const img = (relPath) => `http://127.0.0.1:5000/product-images/${relPath}`;

  const categories = [
    {
      id: 1,
      slug: "electronics",
      name: "Electronics",
      description: "Audio, wearables, mobile tech and smart gadgets",
      image: img("Electronics/headphones/17743820_1.jpg"),
    },
    {
      id: 2,
      slug: "fashion",
      name: "Fashion",
      description: "Everyday clothing, ethnic wear and footwear",
      image: img("WomensClothing/dresses/21664722_1.jpg"),
    },
    {
      id: 3,
      slug: "home",
      name: "Home & Living",
      description: "Bedding, furniture and décor for your space",
      image: img("HomeAndLiving/bedsheets/18602872_1.jpg"),
    },
    {
      id: 4,
      slug: "beauty",
      name: "Beauty",
      description: "Skincare, haircare, fragrance and self-care",
      image: img("BeautyAndPersonalCare/hair-accessory/21996616_1.jpg"),
    },
    {
      id: 5,
      slug: "sports",
      name: "Sports & Fitness",
      description: "Gear for training, yoga and the outdoors",
      image: img("SportsAndFitness/yoga-mats/18601682_1.jpg"),
    },
    {
      id: 6,
      slug: "accessories",
      name: "Accessories",
      description: "Bags, wallets, watches, eyewear and jewellery",
      image: img("BagsAndWallets/backpacks/1376949_1.jpg"),
    },
  ];

  const products = [
    {
      id: 101,
      name: "Wireless Noise-Cancelling Headphones",
      category: "electronics",
      price: 7999,
      originalPrice: 11999,
      rating: 4.6,
      reviewCount: 312,
      stock: 24,
      featured: true,
      badge: "Bestseller",
      image: img("Electronics/headphones/19219056_1.jpg"),
      description:
        "Over-ear headphones with active noise cancellation, 30-hour battery life and plush memory-foam cushions.",
    },
    {
      id: 102,
      name: "Smart Fitness Watch",
      category: "electronics",
      price: 5499,
      originalPrice: 6999,
      rating: 4.4,
      reviewCount: 198,
      stock: 40,
      featured: true,
      badge: "New",
      image: img("Electronics/headphones/17743820_1.jpg"),
      description:
        "Track workouts, heart rate and sleep with a bright AMOLED display and 7-day battery.",
    },
    {
      id: 103,
      name: "Instant Film Camera",
      category: "electronics",
      price: 6499,
      originalPrice: null,
      rating: 4.5,
      reviewCount: 87,
      stock: 15,
      featured: true,
      badge: null,
      image: img("Electronics/headphones/16193242_1.jpg"),
      description:
        "Point, shoot and print. A fun instant camera with built-in flash and selfie mirror.",
    },
    {
      id: 104,
      name: "Ultra-Slim Laptop 14\"",
      category: "electronics",
      price: 58999,
      originalPrice: 64999,
      rating: 4.7,
      reviewCount: 143,
      stock: 8,
      featured: false,
      badge: null,
      image: img("Electronics/mobile-accessories/18932802_1.jpg"),
      description:
        "Lightweight 14-inch laptop with all-day battery, 16GB RAM and a fast 512GB SSD.",
    },
    {
      id: 201,
      name: "Classic Running Sneakers",
      category: "fashion",
      price: 3299,
      originalPrice: 4499,
      rating: 4.3,
      reviewCount: 256,
      stock: 60,
      featured: true,
      badge: "Sale",
      image: img("Footwear/sports-shoes/17745816_1.jpg"),
      description:
        "Breathable mesh upper and cushioned sole for everyday runs and casual wear.",
    },
    {
      id: 202,
      name: "Essential Cotton T-Shirt",
      category: "fashion",
      price: 799,
      originalPrice: null,
      rating: 4.2,
      reviewCount: 421,
      stock: 120,
      featured: false,
      badge: null,
      image: img("WomensClothing/dresses/21664722_1.jpg"),
      description:
        "Soft 100% cotton crew-neck tee with a relaxed fit. A wardrobe staple.",
    },
    {
      id: 203,
      name: "Knit Winter Sweater",
      category: "fashion",
      price: 1899,
      originalPrice: 2499,
      rating: 4.4,
      reviewCount: 76,
      stock: 35,
      featured: true,
      badge: null,
      image: img("UnisexClothing/sweaters/18430170_1.jpg"),
      description:
        "Cosy knit sweater in a timeless silhouette, perfect for layering.",
    },
    {
      id: 301,
      name: "Modern Accent Sofa",
      category: "home",
      price: 24999,
      originalPrice: 29999,
      rating: 4.6,
      reviewCount: 54,
      stock: 5,
      featured: true,
      badge: "Limited",
      image: img("HomeAndLiving/bedsheets/18602872_1.jpg"),
      description:
        "Mid-century inspired sofa with solid wood legs and stain-resistant upholstery.",
    },
    {
      id: 401,
      name: "Signature Eau de Parfum",
      category: "beauty",
      price: 2899,
      originalPrice: null,
      rating: 4.5,
      reviewCount: 133,
      stock: 30,
      featured: true,
      badge: null,
      image: img("BeautyAndPersonalCare/hair-accessory/21996616_1.jpg"),
      description:
        "A warm, long-lasting fragrance with notes of amber, vanilla and cedarwood.",
    },
    {
      id: 402,
      name: "Daily Skincare Set",
      category: "beauty",
      price: 1599,
      originalPrice: 1999,
      rating: 4.3,
      reviewCount: 98,
      stock: 45,
      featured: false,
      badge: null,
      image: img("BeautyAndPersonalCare/hair-accessory/21996616_1.jpg"),
      description:
        "Cleanser, toner and moisturiser trio for a simple, effective daily routine.",
    },
    {
      id: 501,
      name: "Non-Slip Yoga Mat",
      category: "sports",
      price: 1299,
      originalPrice: 1699,
      rating: 4.4,
      reviewCount: 142,
      stock: 80,
      featured: false,
      badge: null,
      image: img("SportsAndFitness/yoga-mats/18601682_1.jpg"),
      description:
        "6mm cushioned mat with a textured grip surface and carry strap.",
    },
    {
      id: 601,
      name: "Polarized Sunglasses",
      category: "accessories",
      price: 1499,
      originalPrice: 2199,
      rating: 4.2,
      reviewCount: 167,
      stock: 70,
      featured: true,
      badge: "Sale",
      image: img("WatchesAndEyewear/sunglasses/17609480_1.jpg"),
      description:
        "UV400 polarized lenses in a lightweight frame for everyday sun protection.",
    },
    {
      id: 602,
      name: "Everyday Canvas Backpack",
      category: "accessories",
      price: 2199,
      originalPrice: null,
      rating: 4.5,
      reviewCount: 211,
      stock: 50,
      featured: false,
      badge: null,
      image: img("BagsAndWallets/backpacks/1376949_1.jpg"),
      description:
        "Water-resistant backpack with padded laptop sleeve and quick-access pockets.",
    },
    {
      id: 603,
      name: "Minimalist Analog Watch",
      category: "accessories",
      price: 3999,
      originalPrice: 4999,
      rating: 4.6,
      reviewCount: 189,
      stock: 22,
      featured: false,
      badge: null,
      image: img("BagsAndWallets/clutches/18193844_1.jpg"),
      description:
        "Clean dial, sapphire-coated glass and a genuine leather strap.",
    },
  ];

  window.NovaCartData = Object.freeze({ categories, products });
})();
