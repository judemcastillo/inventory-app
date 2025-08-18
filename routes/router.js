const {Router} =require('express');
const router = Router();
const controller = require('../controller/controller');

router.get("/", controller.getItems);
router.get("/item/:id", controller.getItemEditForm);
router.put("/item/:id", controller.updateItem);
router.delete("/item/:id", controller.deleteItem);
router.get("/add", controller.addItemForm);
router.post("/add", controller.addItem);

module.exports = router;
