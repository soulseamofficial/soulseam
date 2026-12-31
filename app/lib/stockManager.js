import Product from "@/app/models/product";
import mongoose from "mongoose";

/**
 * Reduces stock for a product size atomically
 * Prevents overselling and automatically deactivates product when out of stock
 * 
 * @param {string|ObjectId} productId - Product ID
 * @param {string} selectedSize - Size to reduce (S, M, L, XL)
 * @param {number} quantity - Quantity to reduce (default: 1)
 * @param {object} session - MongoDB session for transactions (optional)
 * @returns {Promise<{success: boolean, message?: string, product?: object}>}
 */
export async function reduceStock(productId, selectedSize, quantity = 1, session = null) {
  try {
    // Validate inputs
    if (!productId || !selectedSize) {
      return {
        success: false,
        message: "Product ID and size are required",
      };
    }

    // 🔥 CRITICAL: Validate ObjectId BEFORE querying MongoDB
    if (!mongoose.Types.ObjectId.isValid(productId)) {
      console.error("reduceStock: Invalid ObjectId format", {
        productId,
        type: typeof productId,
      });
      return {
        success: false,
        message: "Invalid product ID format",
      };
    }

    if (quantity <= 0) {
      return {
        success: false,
        message: "Quantity must be greater than 0",
      };
    }

    // Validate size
    const validSizes = ["S", "M", "L", "XL"];
    if (!validSizes.includes(selectedSize.toUpperCase())) {
      return {
        success: false,
        message: `Invalid size: ${selectedSize}. Must be one of: ${validSizes.join(", ")}`,
      };
    }

    const normalizedSize = selectedSize.toUpperCase();
    const productObjectId = new mongoose.Types.ObjectId(productId);

    // Atomic update: Reduce stock only if available stock >= quantity
    // This prevents race conditions and overselling
    // Use arrayFilters to ensure we check stock for the SPECIFIC size being updated
    const updateOptions = {
      arrayFilters: [{ 
        "elem.size": normalizedSize,
        "elem.stock": { $gte: quantity } // Ensure THIS specific size has sufficient stock
      }],
    };
    
    // Include session if provided (for transactions)
    if (session) {
      updateOptions.session = session;
    }

    const updateResult = await Product.updateOne(
      {
        _id: productObjectId,
        // Document must have this size with enough stock, otherwise only totalStock would change
        sizes: { $elemMatch: { size: normalizedSize, stock: { $gte: quantity } } },
      },
      {
        $inc: {
          "sizes.$[elem].stock": -quantity,
          totalStock: -quantity,
        },
      },
      updateOptions
    );

    // Check if update was successful (matched and modified)
    if (updateResult.matchedCount === 0) {
      // Product not found or size not found or insufficient stock
      // Fetch product to provide better error message
      const product = await Product.findById(productObjectId);
      
      if (!product) {
        return {
          success: false,
          message: "Product not found",
        };
      }

      // Check if size exists
      const sizeEntry = product.sizes.find((s) => s.size === normalizedSize);
      if (!sizeEntry) {
        return {
          success: false,
          message: `Size ${normalizedSize} not available for this product`,
        };
      }

      // Check stock
      if (sizeEntry.stock < quantity) {
        return {
          success: false,
          message: "Selected size is out of stock",
        };
      }

      // Fallback error
      return {
        success: false,
        message: "Selected size is out of stock",
      };
    }

    if (updateResult.modifiedCount === 0) {
      return {
        success: false,
        message: "Stock reduction failed - no changes made",
      };
    }

    // After successful stock reduction, keep totalStock equal to the sizes and deactivate at 0
    const findOptions = session ? { session } : {};
    const updatedProduct = await Product.findById(productObjectId, null, findOptions);
    
    const sizesTotal = updatedProduct?.sizes.reduce((sum, s) => sum + (s.stock || 0), 0);
    if (updatedProduct && updatedProduct.totalStock !== sizesTotal) {
      await Product.updateOne({ _id: productObjectId }, { $set: { totalStock: sizesTotal } }, findOptions);
    }

    if (updatedProduct && sizesTotal <= 0 && updatedProduct.isActive !== false) {
      // Auto-deactivate product when out of stock
      const deactivateOptions = session ? { session } : {};
      await Product.findByIdAndUpdate(
        productObjectId,
        { $set: { isActive: false, soldOutInactive: true } },
        deactivateOptions
      );
      
      console.log(`✅ Product ${productObjectId} auto-deactivated (totalStock: 0)`);
    }

    return {
      success: true,
      product: updatedProduct,
    };
  } catch (error) {
    // Another order is changing this product: let the transaction try again
    if (session && error.hasErrorLabel?.("TransientTransactionError")) throw error;
    console.error("❌ Stock reduction error:", error);
    return {
      success: false,
      message: error.message || "Failed to reduce stock",
    };
  }
}

/**
 * Puts stock back for one size, e.g. when an order is cancelled. Must run inside a transaction.
 * A product that went inactive by selling out becomes active again.
 */
export async function addStock(productId, selectedSize, quantity, session) {
  const size = String(selectedSize || "").toUpperCase();
  const product = await Product.findById(productId).session(session).lean();
  if (!product || !size) return; // product deleted since

  // A size that sold out may have been removed when the admin edited the product
  if (product.sizes.some((s) => s.size === size)) {
    await Product.updateOne({ _id: productId, "sizes.size": size }, { $inc: { "sizes.$.stock": quantity } }, { session });
  } else {
    await Product.updateOne({ _id: productId }, { $push: { sizes: { size, stock: quantity } } }, { session });
  }
  const totalStock = product.sizes.reduce((sum, s) => sum + (s.stock || 0), 0) + quantity;
  await Product.updateOne(
    { _id: productId },
    {
      $set: { totalStock, ...(product.soldOutInactive && { isActive: true }) },
      $unset: { soldOutInactive: "" },
    },
    { session }
  );
}

/**
 * Reduces stock for multiple items in an order
 * Uses Promise.all for parallel processing
 * 
 * @param {Array<{productId: string, size: string, quantity: number}>} items - Array of items to reduce stock for
 * @param {object} session - MongoDB session for transactions (optional)
 * @returns {Promise<{success: boolean, errors?: Array<string>, results?: Array}>}
 */
export async function reduceStockForOrderItems(items, session = null) {
  try {
    if (!Array.isArray(items) || items.length === 0) {
      return {
        success: false,
        errors: ["No items provided"],
      };
    }

    // Process all stock reductions in parallel
    const stockReductionPromises = items.map((item) =>
      reduceStock(item.productId, item.size, item.quantity || 1, session)
    );

    const results = await Promise.all(stockReductionPromises);

    // Check if all reductions were successful
    const failures = results.filter((r) => !r.success);
    
    if (failures.length > 0) {
      const errors = failures.map((f) => f.message || "Stock reduction failed");
      return {
        success: false,
        errors,
        results,
      };
    }

    return {
      success: true,
      results,
    };
  } catch (error) {
    console.error("❌ Batch stock reduction error:", error);
    return {
      success: false,
      errors: [error.message || "Failed to reduce stock for order items"],
    };
  }
}
