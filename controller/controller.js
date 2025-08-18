const pool = require("../database/pool");

async function getItems(req, res) {
	try {
		const { rows } = await pool.query(`
      SELECT
        i.id, i.name, i.brand, i.size, i.image, i.price, i.quantity,
        i.category_id,
        c.name AS category_name,
        COALESCE(
          array_agg(t.name ORDER BY t.name)
          FILTER (WHERE t.id IS NOT NULL),
          '{}'
        ) AS tags
      FROM items i
      LEFT JOIN categories c ON c.id = i.category_id
      LEFT JOIN item_tags it  ON it.item_id = i.id
      LEFT JOIN tags t        ON t.id = it.tag_id
      GROUP BY i.id, c.name
      ORDER BY i.name
    `);
		res.render("index", { title: "Items", items: rows });
	} catch (error) {
		console.error("Error fetching items:", error);
		res.status(500).json({ error: "Internal server error" });
	}
}

async function getItemEditForm(req, res) {
	const id = Number(req.params.id);
	try {
		const itemQ = await pool.query(
			`SELECT
        i.id, i.name, i.brand, i.size, i.image, i.price, i.quantity,
        i.category_id,
        c.name AS category_name,
        COALESCE(
          array_agg(t.name ORDER BY t.name)
          FILTER (WHERE t.id IS NOT NULL),
          '{}'
        ) AS tags
      FROM items i
      LEFT JOIN categories c ON c.id = i.category_id
      LEFT JOIN item_tags it  ON it.item_id = i.id
      LEFT JOIN tags t        ON t.id = it.tag_id
      WHERE i.id =$1
      GROUP BY i.id, c.name
      `,
			[id]
		);
		if (!itemQ.rows.length) return res.status(404).send("Item not found");
		const item = itemQ.rows[0];

		const catQ = await pool.query(`SELECT * FROM categories ORDER BY name`);
		const tagQ = await pool.query(`SELECT * FROM tags ORDER BY name`);
		const selectedTagsQ = await pool.query(
			`SELECT COALESCE(array_agg(tag_id), '{}') AS tag_ids FROM item_tags WHERE item_id = $1`,
			[id]
		);
		const selectedTagIds = selectedTagsQ.rows[0].tag_ids || [];
		res.render("edit", {
			title: `Edit Item ${item.name}`,
			item,
			categories: catQ.rows,
			tags: tagQ.rows,
			selectedTagIds,
			errors: [],
		});
	} catch (err) {
		console.error("Error fetching item:", err);
		res.status(500).send("Internal server error");
	}
}

// PUT /item/:id -> save edits (and tags)
async function updateItem(req, res) {
	const id = Number(req.params.id);
	const { name, brand, size, image, price, quantity, category_id } = req.body;

	// normalize tags from checkbox inputs (may be string or array or undefined)
	let tagIds = req.body.tags || [];
	if (!Array.isArray(tagIds)) tagIds = tagIds ? [tagIds] : [];
	tagIds = tagIds.map(Number).filter((n) => Number.isInteger(n));

	if (!name || !price || Number.isNaN(Number(price))) {
		// minimal validation -> re-render with errors
		const catsQ = await pool.query(
			`SELECT id, name FROM categories ORDER BY name`
		);
		const tagsQ = await pool.query(`SELECT id, name FROM tags ORDER BY name`);
		return res.status(400).render("item_edit", {
			title: `Edit ${name || "Item"}`,
			item: { id, name, brand, size, image, price, quantity, category_id },
			categories: catsQ.rows,
			tags: tagsQ.rows,
			selectedTagIds: tagIds,
			errors: [{ msg: "Name and a valid price are required." }],
		});
	}

	try {
		await pool.query(
			`UPDATE items
       SET name=$1, brand=$2, size=$3, image=$4, price=$5, quantity=$6, category_id=$7
       WHERE id=$8`,
			[
				name,
				brand || null,
				size || null,
				image || null,
				price,
				quantity || 0,
				category_id || null,
				id,
			]
		);

		// replace tags
		await pool.query(`DELETE FROM item_tags WHERE item_id = $1`, [id]);
		for (const tagId of tagIds) {
			await pool.query(
				`INSERT INTO item_tags (item_id, tag_id)
         VALUES ($1, $2)
         ON CONFLICT DO NOTHING`,
				[id, tagId]
			);
		}

		res.redirect("/"); // back to list
	} catch (e) {
		console.error(e);
		res.status(500).send("Internal server error");
	}
}

// DELETE /item/:id
async function deleteItem(req, res) {
	try {
		await pool.query(`DELETE FROM items WHERE id=$1`, [req.params.id]);
		// item_tags rows are removed via ON DELETE CASCADE
		res.redirect("/");
	} catch (e) {
		console.error(e);
		res.status(500).send("Internal server error");
	}
}

async function addItemForm(req, res) {
	try {
		const [catsQ, tagsQ] = await Promise.all([
			pool.query("SELECT id, name FROM categories ORDER BY name"),
			pool.query("SELECT id, name FROM tags ORDER BY name"),
		]);
		res.render("addItem", {
			title: "Add Item",
			item: {
				name: "",
				brand: "",
				size: "",
				image: "",
				price: "",
				quantity: 0,
				category_id: "",
			},
			categories: catsQ.rows,
			tags: tagsQ.rows,
			selectedTagIds: [],
			errors: [],
		});
	} catch (e) {
		console.error(e);
		res.status(500).send("Internal server error");
	}
}

/** POST /add -> create item + its tags (transaction) */
async function addItem(req, res) {
	const { name, brand, size, image, price, quantity, category_id } = req.body;

	// normalize tags from checkboxes
	let tagIds = req.body.tags || [];
	if (!Array.isArray(tagIds)) tagIds = tagIds ? [tagIds] : [];
	tagIds = tagIds.map(Number).filter((n) => Number.isInteger(n));

	// minimal validation
	const priceNum = Number(price);
	const qtyNum = Number(quantity || 0);
	if (
		!name ||
		Number.isNaN(priceNum) ||
		priceNum < 0 ||
		Number.isNaN(qtyNum) ||
		qtyNum < 0
	) {
		const [catsQ, tagsQ] = await Promise.all([
			pool.query("SELECT id, name FROM categories ORDER BY name"),
			pool.query("SELECT id, name FROM tags ORDER BY name"),
		]);
		return res.status(400).render("add", {
			title: "Add Item",
			item: { name, brand, size, image, price, quantity, category_id },
			categories: catsQ.rows,
			tags: tagsQ.rows,
			selectedTagIds: tagIds,
			errors: [
				{
					msg: "Name, non-negative price, and non-negative quantity are required.",
				},
			],
		});
	}

	const client = await pool.connect();
	try {
		await client.query("BEGIN");

		// insert item
		const ins = await client.query(
			`INSERT INTO items (name, brand, size, image, price, quantity, category_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       RETURNING id`,
			[
				name,
				brand || null,
				size || null,
				image || null,
				priceNum,
				qtyNum,
				category_id || null,
			]
		);
		const itemId = ins.rows[0].id;

		// attach tags (if any)
		if (tagIds.length) {
			const values = tagIds.map((tid, i) => `($1, $${i + 2})`).join(", ");
			await client.query(
				`INSERT INTO item_tags (item_id, tag_id) VALUES ${values} ON CONFLICT DO NOTHING`,
				[itemId, ...tagIds]
			);
		}

		await client.query("COMMIT");
		res.redirect("/");
	} catch (e) {
		await client.query("ROLLBACK");
		console.error("Create item failed:", e);
		res.status(500).send("Internal server error");
	} finally {
		client.release();
	}
}

module.exports = {
	getItems,
	getItemEditForm,
	updateItem,
	deleteItem,
	addItemForm,
	addItem,
};
