const { Router } = require("express");
const router = Router();
const controller = require("../controller/controller");

//Home
router.get("/", controller.getItems);
//Edit Item
router.get("/item/:id", controller.getItemEditForm);
router.put("/item/:id", controller.updateItem);
router.delete("/item/:id", controller.deleteItem);
//Create Category and Tags
router.post("/categories", controller.createCategory);
router.post("/tags", controller.createTag);
//Add Item
router.get("/add", controller.addItemForm);
router.post("/add", controller.addItem);
//Search Item
router.get("/search", controller.searchItems);

module.exports = router;
