export const runtime = "nodejs";

import { connectDB } from "../../../lib/db";
import Product from "../../../models/product";
import { getCloudinary } from "@/app/lib/cloudinary";
import { requireAdminAuth } from "@/app/lib/adminAuth";
import { NextResponse } from "next/server";

/* ================= CREATE PRODUCT ================= */
export async function POST(req) {
  // Verify admin authentication
  const { authorized, error } = await requireAdminAuth(req);
  
  if (!authorized) {
    return NextResponse.json({ error: error || "Unauthorized" }, { status: 401 });
  }
  try {
    await connectDB();

    const formData = await req.formData();

    const title = formData.get("title");
    const price = Number(formData.get("price"));
    const compareAtPriceRaw = formData.get("compareAtPrice");
    const compareAtPrice = compareAtPriceRaw ? Number(compareAtPriceRaw) : null;
    const description = formData.get("description");
    const category = formData.get("category");

    /* 🔥 SIZE-WISE STOCK */
    const sizes = [
      { size: "S", stock: Number(formData.get("stock_S") || 0) },
      { size: "M", stock: Number(formData.get("stock_M") || 0) },
      { size: "L", stock: Number(formData.get("stock_L") || 0) },
      { size: "XL", stock: Number(formData.get("stock_XL") || 0) },
    ].filter((s) => s.stock > 0);

    if (!title || !price || !description || !category || sizes.length === 0) {
      return Response.json(
        { error: "Missing required fields or sizes" },
        { status: 400 }
      );
    }

    // ✅ VALIDATION: Prevent fake discounts
    if (compareAtPrice && compareAtPrice <= price) {
      return Response.json(
        { error: "Original price must be higher than selling price" },
        { status: 400 }
      );
    }

    const existing = await Product.findOne({ title: title.trim() });
    if (existing) {
      return Response.json(
        { error: "Product already exists" },
        { status: 409 }
      );
    }

    /* 🔥 IMAGE UPLOAD TO CLOUDINARY */
    const files = formData.getAll("images");
    if (!files || files.length === 0) {
      return Response.json(
        { error: "At least one image required" },
        { status: 400 }
      );
    }

    // Configure and get Cloudinary instance
    const cloudinary = getCloudinary();

    const uploadedImages = [];

    for (const file of files) {
      const bytes = await file.arrayBuffer();
      const buffer = Buffer.from(bytes);

      const uploadResult = await new Promise((resolve, reject) => {
        cloudinary.uploader
          .upload_stream(
            {
              folder: "soulseam/products",
              resource_type: "image",
            },
            (error, result) => {
              if (error) reject(error);
              else resolve(result);
            }
          )
          .end(buffer);
      });

      uploadedImages.push(uploadResult.secure_url);
    }

    /* 🔥 SAVE PRODUCT */
    const product = await Product.create({
      title: title.trim(),
      price,
      compareAtPrice,
      description,
      category,
      images: uploadedImages, // ✅ Cloudinary URLs
      sizes,
      isActive: true, // New products are active by default
    });

    console.log(`[Admin Products] Product created: ${product.title} (ID: ${product._id})`);
    return NextResponse.json(product, { status: 201 });
  } catch (err) {
    console.error("[Admin Products] POST error:", err);
    return NextResponse.json(
      { error: "Server error" },
      { status: 500 }
    );
  }
}

/* ================= READ PRODUCTS ================= */
export async function GET(req) {
  // Verify admin authentication
  const { authorized, error } = await requireAdminAuth(req);
  
  if (!authorized) {
    return NextResponse.json({ error: error || "Unauthorized" }, { status: 401 });
  }

  try {
    await connectDB();

    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (id) {
      const product = await Product.findById(id).lean();
      if (!product) {
        return NextResponse.json({ error: "Product not found" }, { status: 404 });
      }
      // Ensure images array exists and is properly formatted
      const productData = {
        ...product,
        images: product.images || [],
      };
      return NextResponse.json(productData, {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
          "Pragma": "no-cache",
          "Expires": "0",
        },
      });
    }

    const products = await Product.find().sort({ createdAt: -1 });
    console.log(`[Admin Products] Fetched ${products.length} products`);
    return NextResponse.json(products, {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate, proxy-revalidate",
        "Pragma": "no-cache",
        "Expires": "0",
      },
    });
  } catch (err) {
    console.error("[Admin Products] GET error:", err);
    return NextResponse.json(
      { error: "Failed to fetch products" },
      { status: 500 }
    );
  }
}

/* ================= UPDATE PRODUCT ================= */
export async function PUT(req) {
  // Verify admin authentication
  const { authorized, error } = await requireAdminAuth(req);
  
  if (!authorized) {
    return NextResponse.json({ error: error || "Unauthorized" }, { status: 401 });
  }

  try {
    await connectDB();

    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    
    if (!id) {
      return NextResponse.json(
        { error: "Product ID required" },
        { status: 400 }
      );
    }

    // Fetch existing product for validation
    const existingProduct = await Product.findById(id);
    if (!existingProduct) {
      return NextResponse.json(
        { error: "Product not found" },
        { status: 404 }
      );
    }

    // Check if request is FormData (for image uploads) or JSON
    const contentType = req.headers.get("content-type") || "";
    let updateData = {};
    let finalImages = existingProduct.images || [];

    if (contentType.includes("multipart/form-data")) {
      // Handle FormData (with images)
      const formData = await req.formData();

      // Extract text fields
      const title = formData.get("title");
      const price = formData.get("price");
      const compareAtPriceRaw = formData.get("compareAtPrice");
      const description = formData.get("description");
      const category = formData.get("category");
      const sizesJson = formData.get("sizes");
      const existingImagesJson = formData.get("existingImages");

      // Build update object
      if (title) updateData.title = title;
      if (price) updateData.price = Number(price);
      if (compareAtPriceRaw) {
        updateData.compareAtPrice = Number(compareAtPriceRaw) || null;
      } else if (compareAtPriceRaw === "") {
        updateData.compareAtPrice = null;
      }
      if (description) updateData.description = description;
      if (category) updateData.category = category;
      if (sizesJson) {
        try {
          updateData.sizes = JSON.parse(sizesJson);
        } catch (e) {
          return NextResponse.json(
            { error: "Invalid sizes format" },
            { status: 400 }
          );
        }
      }

      // Handle images: merge existing + new uploads
      if (existingImagesJson) {
        try {
          const existingImagesArray = JSON.parse(existingImagesJson);
          
          // Upload new images to Cloudinary
          const newImageFiles = formData.getAll("newImages");
          const cloudinary = getCloudinary();
          const uploadedImages = [];

          for (const file of newImageFiles) {
            if (file && file.size > 0) {
              const bytes = await file.arrayBuffer();
              const buffer = Buffer.from(bytes);

              const uploadResult = await new Promise((resolve, reject) => {
                cloudinary.uploader
                  .upload_stream(
                    {
                      folder: "soulseam/products",
                      resource_type: "image",
                    },
                    (error, result) => {
                      if (error) reject(error);
                      else resolve(result);
                    }
                  )
                  .end(buffer);
              });

              uploadedImages.push(uploadResult.secure_url);
            }
          }

          // Merge: existingImages (from form) + newUploads
          // The frontend already handles deletion by not including deleted images in existingImagesJson
          // Check if new images should come first (when there are no existing images)
          const newImagesFirst = formData.get("newImagesFirst") === "true";
          if (newImagesFirst) {
            finalImages = [...uploadedImages, ...existingImagesArray];
          } else {
            finalImages = [...existingImagesArray, ...uploadedImages];
          }

          // Validation: At least one image required
          if (finalImages.length === 0) {
            return NextResponse.json(
              { error: "At least one image is required" },
              { status: 400 }
            );
          }

          // Validation: Max 6 images
          if (finalImages.length > 6) {
            return NextResponse.json(
              { error: "Maximum 6 images allowed" },
              { status: 400 }
            );
          }

          updateData.images = finalImages;
        } catch (e) {
          console.error("[Admin Products] Image processing error:", e);
          return NextResponse.json(
            { error: "Failed to process images" },
            { status: 500 }
          );
        }
      }
    } else {
      // Handle JSON (backward compatibility for non-image updates)
      const body = await req.json();

      if (body.title !== undefined) updateData.title = body.title;
      if (body.price !== undefined) updateData.price = body.price;
      if (body.compareAtPrice !== undefined) {
        updateData.compareAtPrice = body.compareAtPrice || null;
      }
      if (body.description !== undefined) updateData.description = body.description;
      if (body.category !== undefined) updateData.category = body.category;
      if (body.sizes !== undefined) updateData.sizes = body.sizes;
      if (body.isActive !== undefined) {
        updateData.isActive = body.isActive;
        updateData.soldOutInactive = false; // the admin decides now
      }
      if (body.isFreeReward !== undefined) updateData.isFreeReward = Boolean(body.isFreeReward);
      if (body.images !== undefined) updateData.images = body.images;
    }

    // ✅ VALIDATION: Prevent fake discounts
    const finalPrice = updateData.price !== undefined ? updateData.price : existingProduct.price;
    const finalCompareAtPrice = updateData.compareAtPrice !== undefined 
      ? updateData.compareAtPrice 
      : existingProduct.compareAtPrice;
    
    if (finalCompareAtPrice && finalCompareAtPrice <= finalPrice) {
      return NextResponse.json(
        { error: "Original price must be higher than selling price" },
        { status: 400 }
      );
    }

    // The pre-save hook does not run for updates, so keep totalStock equal to the sizes here
    if (Array.isArray(updateData.sizes)) {
      updateData.totalStock = updateData.sizes.reduce((sum, s) => sum + (Number(s.stock) || 0), 0);
    }

    const updated = await Product.findByIdAndUpdate(
      id,
      updateData,
      { new: true }
    );

    console.log(`[Admin Products] Product updated: ${updated.title} (ID: ${updated._id})`);
    return NextResponse.json(updated);
  } catch (err) {
    console.error("[Admin Products] PUT error:", err);
    return NextResponse.json(
      { error: "Update failed" },
      { status: 500 }
    );
  }
}

/* ================= DELETE PRODUCT ================= */
export async function DELETE(req) {
  // Verify admin authentication
  const { authorized, error } = await requireAdminAuth(req);
  
  if (!authorized) {
    return NextResponse.json({ error: error || "Unauthorized" }, { status: 401 });
  }

  try {
    await connectDB();

    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (!id) {
      return NextResponse.json(
        { error: "Product id required" },
        { status: 400 }
      );
    }

    const deleted = await Product.findByIdAndDelete(id);
    
    if (!deleted) {
      return NextResponse.json(
        { error: "Product not found" },
        { status: 404 }
      );
    }

    console.log(`[Admin Products] Product deleted (ID: ${id})`);
    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[Admin Products] DELETE error:", err);
    return NextResponse.json(
      { error: "Delete failed" },
      { status: 500 }
    );
  }
}
