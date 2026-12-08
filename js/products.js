(function () {
  const categories = {
    Shoes: {
      folder: 'shose',
      subcategories: ['Casual Shoes', 'Formal Shoes', 'Sneakers', 'Sports Shoes', 'Loafers', 'Boots', 'Slides & Sandals'],
      products: [
        ['0523d3da7d4dfb5294084130a0c11eb0.jpg', 'Monogram Leather Slides', 'Slides & Sandals', 6800, 'Brown'],
        ['072c42e37afc0b3ada71669efbceaa55.jpg', 'Soft-Fleece Logo Slides', 'Slides & Sandals', 5900, 'Black'],
        ['1580967807_1685969161_2.jpg', 'Signature Pool Slides', 'Slides & Sandals', 6200, 'Black'],
        ['7b9a11c096236e572cd5e79c0054e000.jpg', 'Lace-Up Leather Boots', 'Boots', 18500, 'Black'],
        ['8a2f93761444e5cc7129006fb07b7461.jpg', 'Polished Leather Loafers', 'Loafers', 14900, 'Black'],
        ['97d378745c2963df84ebb141f8b175ab.jpg', 'Blue Monogram Slides', 'Slides & Sandals', 7200, 'Blue'],
        ['a156df8bec34e218061a6efdd91737fc.jpg', 'Court-Style White Sneakers', 'Sneakers', 16500, 'White'],
        ['a1730899401447_7262.jpg', 'Textured Leather Trainers', 'Casual Shoes', 17800, 'Black'],
        ['a1730899412411_7544.jpg', 'Two-Tone Court Sneakers', 'Sneakers', 17200, 'Black'],
        ['b0e201366087088217dc60736ead254e.jpg', 'Embroidered Velvet Loafers', 'Loafers', 13200, 'Black'],
        ['cmp_i1736172275998_9828_0_0.jpg', 'Navy Lace-Up Sneakers', 'Sneakers', 15900, 'Navy']
      ]
    },
    Watches: {
      folder: 'watches',
      subcategories: ['Classic Watches', 'Minimal Watches', 'Sport Watches', 'Luxury Watches', 'Digital Watches', 'Chronograph Watches'],
      products: [
        ['0b504fe61a8bb8bc9ac5102e3787e2a9.jpg', 'Gold-Tone Dress Watch', 'Classic Watches', 24500, 'Gold'],
        ['a1602749246884_7703.jpg', 'Crystal Bezel Watch', 'Luxury Watches', 21900, 'Silver'],
        ['a1694572701337_1360.jpg', 'Midnight Dial Automatic', 'Classic Watches', 26800, 'Silver'],
        ['a1696993910053_3228.jpg', 'Heritage Leather Watch', 'Classic Watches', 19800, 'Black'],
        ['a1745402565716_0456.jpg', 'Open-Heart Blue Watch', 'Luxury Watches', 32500, 'Blue'],
        ['cmp_i1743528316347_8511_0_3.jpg', 'Rose-Gold Minimal Watch', 'Minimal Watches', 23800, 'Rose gold'],
        ['cmp_i1744646106720_5283_0_0.jpg', 'Skeleton Dial Sport Watch', 'Sport Watches', 28900, 'Black'],
        ['cmp_i1744646111380_8853_0_3.jpg', 'Black Steel Skeleton Watch', 'Sport Watches', 26900, 'Black'],
        ['cmp_i1745167328334_6233_0_0.jpg', 'Twin-Tone Chronograph', 'Chronograph Watches', 29900, 'Gold'],
        ['cmp_i1745167835949_973_0_0.jpg', 'Rectangular Heritage Watch', 'Classic Watches', 22500, 'Brown'],
        ['cmp_i1745167952067_2496_0_1.jpg', 'Blue Open-Heart Watch', 'Luxury Watches', 31500, 'Blue']
      ]
    },
    Wallets: {
      folder: 'wallets',
      subcategories: ['Leather Wallets', 'Bifold Wallets', 'Slim Wallets', 'Card Holders', 'Zipper Wallets'],
      products: [
        ['IMG-20231216-WA0102.jpg', 'Monogram Bifold Wallet', 'Bifold Wallets', 7900, 'Blue'],
        ['IMG-20231216-WA0103.jpg', 'Printed Canvas Wallet', 'Bifold Wallets', 7200, 'Green'],
        ['IMG-20231216-WA0104.jpg', 'Graphic Slim Wallet', 'Slim Wallets', 6800, 'Blue'],
        ['IMG-20231216-WA0105.jpg', 'Textured Leather Card Case', 'Card Holders', 6400, 'Grey'],
        ['IMG-20231216-WA0106.jpg', 'Patterned Bifold Wallet', 'Bifold Wallets', 7600, 'Black'],
        ['IMG-20231216-WA0107.jpg', 'Classic Monogram Wallet', 'Leather Wallets', 8200, 'Black'],
        ['IMG-20231216-WA0108.jpg', 'Travel Print Card Holder', 'Card Holders', 5900, 'Blue'],
        ['IMG-20240122-WA0274.jpg', 'Blue Embossed Bifold', 'Bifold Wallets', 8500, 'Blue'],
        ['IMG-20240122-WA0275.jpg', 'Signature Pattern Wallet', 'Leather Wallets', 8900, 'Black'],
        ['IMG-20240122-WA0276.jpg', 'Diamond-Print Card Case', 'Card Holders', 6900, 'Blue'],
        ['IMG-20240129-WA0203.jpg', 'Everyday Slim Wallet Set', 'Slim Wallets', 6200, 'Multi']
      ]
    },
    Sunglasses: {
      folder: 'Sunglasses',
      subcategories: ['Aviator Sunglasses', 'Wayfarer Sunglasses', 'Round Sunglasses', 'Square Sunglasses', 'Sports Sunglasses', 'Polarized Sunglasses'],
      products: [
        ['08bc01ac.jpg', 'Gold Aviator Sunglasses', 'Aviator Sunglasses', 9900, 'Gold'],
        ['1a4942ae.jpg', 'Classic Black Wayfarers', 'Wayfarer Sunglasses', 8900, 'Black'],
        ['1cbaffde.jpg', 'Silver Frame Aviators', 'Aviator Sunglasses', 10400, 'Silver'],
        ['1ecc3be5.jpg', 'Soft-Tint Round Frames', 'Round Sunglasses', 9200, 'Gold'],
        ['1fe2dc0b.jpg', 'Black Acetate Wayfarers', 'Wayfarer Sunglasses', 9500, 'Black'],
        ['2ceebe33.jpg', 'Tortoiseshell Round Frames', 'Round Sunglasses', 11200, 'Tortoise'],
        ['2dd4a22b (1).jpg', 'Bold Square Sunglasses', 'Square Sunglasses', 10900, 'Navy'],
        ['2e266a81.jpg', 'Champagne Round Sunglasses', 'Round Sunglasses', 9700, 'Gold'],
        ['6b8b45f3.jpg', 'Dark Lens Aviators', 'Aviator Sunglasses', 10200, 'Gold'],
        ['6e9dd658.jpg', 'Minimal White Round Frames', 'Round Sunglasses', 8600, 'White'],
        ['9b54d9e8.jpg', 'Classic Gold-Tone Aviators', 'Aviator Sunglasses', 9900, 'Gold']
      ]
    }
  };

  let id = 0;
  const products = Object.entries(categories).flatMap(([category, details]) =>
    details.products.map(([filename, name, subcategory, price, color], index) => {
      id += 1;
      return {
        id: `nx-${String(id).padStart(3, '0')}`,
        name,
        category,
        subcategory,
        price,
        previousPrice: index % 3 === 0 ? Math.round(price * 1.15 / 100) * 100 : null,
        image: `${details.folder}/${encodeURIComponent(filename)}`,
        color,
        stockQuantity: index !== details.products.length - 1 ? 8 : 0,
        inStock: index !== details.products.length - 1,
        featured: index < 3,
        addedOrder: details.products.length - index
      };
    })
  );
  if (typeof window !== 'undefined') {
    window.NEXORA_PRODUCTS = products;
    window.NEXORA_CATEGORIES = categories;
    const prices = new Intl.NumberFormat('en-PK');
    window.formatPKR = value => `PKR ${prices.format(value)}`;
  }
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { categories, products };
  }
})();
