// Generado por scripts/gen-fields.ts — no editar a mano.
// Atributos de input derivados de los esquemas zod de server/src/actions.ts.
export const FIELDS = {
  "getMenu": {},
  "getBranchSettings": {},
  "getKitchenEstimates": {},
  "getServingBoard": {
    "branch": {
      "name": "branch",
      "required": true
    }
  },
  "updateBranchSettings": {
    "staffToken": {
      "name": "staffToken"
    },
    "branch": {
      "name": "branch",
      "required": true
    },
    "active": {
      "name": "active",
      "required": true,
      "type": "checkbox"
    },
    "paused": {
      "name": "paused",
      "required": true,
      "type": "checkbox"
    },
    "whatsappPhone": {
      "name": "whatsappPhone"
    },
    "hours": {
      "open": {
        "name": "open",
        "required": true
      },
      "close": {
        "name": "close",
        "required": true
      },
      "closed": {
        "name": "closed",
        "required": true,
        "type": "checkbox"
      },
      "allDay": {
        "name": "allDay",
        "required": true,
        "type": "checkbox"
      }
    },
    "specialHours": {
      "name": "specialHours"
    }
  },
  "setKitchenPaused": {
    "staffToken": {
      "name": "staffToken"
    },
    "branch": {
      "name": "branch",
      "required": true
    },
    "paused": {
      "name": "paused",
      "required": true,
      "type": "checkbox"
    }
  },
  "setKitchenBusy": {
    "staffToken": {
      "name": "staffToken"
    },
    "branch": {
      "name": "branch",
      "required": true
    },
    "busy": {
      "name": "busy",
      "required": true,
      "type": "checkbox"
    }
  },
  "getSiteContent": {
    "lang": {
      "name": "lang"
    }
  },
  "updateSiteContent": {
    "staffToken": {
      "name": "staffToken"
    },
    "heroTitle": {
      "name": "heroTitle",
      "required": true
    },
    "heroSubtitle": {
      "name": "heroSubtitle"
    },
    "heroItemKey": {
      "name": "heroItemKey"
    },
    "popularKeys": {
      "name": "popularKeys"
    },
    "offerBadge": {
      "name": "offerBadge"
    },
    "offerTitle": {
      "name": "offerTitle"
    },
    "offerText": {
      "name": "offerText"
    },
    "offerItemKey": {
      "name": "offerItemKey"
    }
  },
  "setMarketEnabled": {
    "staffToken": {
      "name": "staffToken"
    },
    "enabled": {
      "name": "enabled",
      "required": true,
      "type": "checkbox"
    }
  },
  "getBackupStatus": {
    "staffToken": {
      "name": "staffToken"
    }
  },
  "runBackupNow": {
    "staffToken": {
      "name": "staffToken"
    }
  },
  "marketListCategories": {
    "staffToken": {
      "name": "staffToken"
    }
  },
  "marketSaveCategory": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "type": "number",
      "step": "any"
    },
    "parentId": {
      "name": "parentId",
      "type": "number",
      "step": "any"
    },
    "name": {
      "name": "name",
      "required": true
    },
    "sortOrder": {
      "name": "sortOrder",
      "type": "number",
      "step": "any"
    },
    "visible": {
      "name": "visible",
      "type": "checkbox"
    },
    "icon": {
      "name": "icon"
    }
  },
  "marketDeleteCategory": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "marketListProducts": {
    "staffToken": {
      "name": "staffToken"
    },
    "query": {
      "name": "query"
    },
    "categoryId": {
      "name": "categoryId",
      "type": "number",
      "step": "any"
    },
    "page": {
      "name": "page",
      "type": "number",
      "step": "any"
    },
    "pageSize": {
      "name": "pageSize",
      "type": "number",
      "step": "any"
    }
  },
  "marketSaveProduct": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "type": "number",
      "step": "any"
    },
    "sku": {
      "name": "sku",
      "required": true
    },
    "barcode": {
      "name": "barcode"
    },
    "brand": {
      "name": "brand"
    },
    "name": {
      "name": "name",
      "required": true
    },
    "presentation": {
      "name": "presentation"
    },
    "unit": {
      "name": "unit"
    },
    "priceCents": {
      "name": "priceCents",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "taxClass": {
      "name": "taxClass"
    },
    "costCents": {
      "name": "costCents",
      "type": "number",
      "step": "any"
    },
    "categoryId": {
      "name": "categoryId",
      "type": "number",
      "step": "any"
    },
    "active": {
      "name": "active",
      "type": "checkbox"
    },
    "orderLimit": {
      "name": "orderLimit",
      "type": "number",
      "step": "any"
    },
    "featured": {
      "name": "featured",
      "type": "checkbox"
    },
    "offerPriceCents": {
      "name": "offerPriceCents",
      "type": "number",
      "step": "any"
    }
  },
  "marketSetProductPhoto": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "image": {
      "dataBase64": {
        "name": "dataBase64",
        "required": true
      },
      "mimeType": {
        "name": "mimeType",
        "required": true
      }
    }
  },
  "marketRemoveProductPhoto": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "marketSetAvailability": {
    "staffToken": {
      "name": "staffToken"
    },
    "productId": {
      "name": "productId",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "branch": {
      "name": "branch",
      "required": true
    },
    "state": {
      "name": "state",
      "required": true
    }
  },
  "marketGetAvailability": {
    "staffToken": {
      "name": "staffToken"
    },
    "productId": {
      "name": "productId",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "marketReceiveStock": {
    "staffToken": {
      "name": "staffToken"
    },
    "productId": {
      "name": "productId",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "branch": {
      "name": "branch",
      "required": true
    },
    "qty": {
      "name": "qty",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "unitCostCents": {
      "name": "unitCostCents",
      "type": "number",
      "step": "any"
    },
    "note": {
      "name": "note"
    }
  },
  "marketAdjustStock": {
    "staffToken": {
      "name": "staffToken"
    },
    "productId": {
      "name": "productId",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "branch": {
      "name": "branch",
      "required": true
    },
    "delta": {
      "name": "delta",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "note": {
      "name": "note",
      "required": true
    }
  },
  "marketWasteStock": {
    "staffToken": {
      "name": "staffToken"
    },
    "productId": {
      "name": "productId",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "branch": {
      "name": "branch",
      "required": true
    },
    "qty": {
      "name": "qty",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "note": {
      "name": "note",
      "required": true
    }
  },
  "marketCountStock": {
    "staffToken": {
      "name": "staffToken"
    },
    "productId": {
      "name": "productId",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "branch": {
      "name": "branch",
      "required": true
    },
    "countedQty": {
      "name": "countedQty",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "note": {
      "name": "note"
    }
  },
  "marketListMovements": {
    "staffToken": {
      "name": "staffToken"
    },
    "productId": {
      "name": "productId",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "branch": {
      "name": "branch"
    },
    "limit": {
      "name": "limit",
      "type": "number",
      "step": "any"
    }
  },
  "marketCatalog": {
    "staffToken": {
      "name": "staffToken"
    },
    "branch": {
      "name": "branch",
      "required": true
    },
    "categoryId": {
      "name": "categoryId",
      "type": "number",
      "step": "any"
    },
    "query": {
      "name": "query"
    },
    "page": {
      "name": "page",
      "type": "number",
      "step": "any"
    },
    "pageSize": {
      "name": "pageSize",
      "type": "number",
      "step": "any"
    }
  },
  "marketSearch": {
    "staffToken": {
      "name": "staffToken"
    },
    "branch": {
      "name": "branch",
      "required": true
    },
    "query": {
      "name": "query",
      "required": true
    },
    "page": {
      "name": "page",
      "type": "number",
      "step": "any"
    },
    "pageSize": {
      "name": "pageSize",
      "type": "number",
      "step": "any"
    }
  },
  "marketStorefront": {
    "staffToken": {
      "name": "staffToken"
    },
    "branch": {
      "name": "branch",
      "required": true
    },
    "categoryId": {
      "name": "categoryId",
      "type": "number",
      "step": "any"
    },
    "query": {
      "name": "query"
    },
    "page": {
      "name": "page",
      "type": "number",
      "step": "any"
    },
    "pageSize": {
      "name": "pageSize",
      "type": "number",
      "step": "any"
    },
    "includeCategories": {
      "name": "includeCategories",
      "type": "checkbox"
    }
  },
  "marketHome": {
    "staffToken": {
      "name": "staffToken"
    },
    "branch": {
      "name": "branch",
      "required": true
    }
  },
  "marketGetProduct": {
    "staffToken": {
      "name": "staffToken"
    },
    "branch": {
      "name": "branch",
      "required": true
    },
    "productId": {
      "name": "productId",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "marketListSlides": {
    "staffToken": {
      "name": "staffToken"
    }
  },
  "marketSaveSlide": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "type": "number",
      "step": "any"
    },
    "title": {
      "name": "title"
    },
    "linkType": {
      "name": "linkType"
    },
    "linkId": {
      "name": "linkId",
      "type": "number",
      "step": "any"
    },
    "sortOrder": {
      "name": "sortOrder",
      "type": "number",
      "step": "any"
    },
    "active": {
      "name": "active",
      "type": "checkbox"
    },
    "image": {
      "name": "image"
    }
  },
  "marketDeleteSlide": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "marketQuickCreateProduct": {
    "staffToken": {
      "name": "staffToken"
    },
    "name": {
      "name": "name",
      "required": true
    },
    "categoryId": {
      "name": "categoryId",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "priceCents": {
      "name": "priceCents",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "qtyBelanger": {
      "name": "qtyBelanger",
      "type": "number",
      "step": "any"
    },
    "taxClass": {
      "name": "taxClass"
    },
    "image": {
      "name": "image"
    }
  },
  "marketCreateTransfer": {
    "staffToken": {
      "name": "staffToken"
    },
    "fromBranch": {
      "name": "fromBranch",
      "required": true
    },
    "toBranch": {
      "name": "toBranch",
      "required": true
    },
    "lines": {
      "productId": {
        "name": "productId",
        "required": true,
        "type": "number",
        "step": "any"
      },
      "qty": {
        "name": "qty",
        "required": true,
        "type": "number",
        "step": "any"
      }
    },
    "note": {
      "name": "note"
    }
  },
  "marketListTransfers": {
    "staffToken": {
      "name": "staffToken"
    },
    "branch": {
      "name": "branch"
    },
    "status": {
      "name": "status"
    },
    "limit": {
      "name": "limit",
      "type": "number",
      "step": "any"
    }
  },
  "marketGetTransfer": {
    "staffToken": {
      "name": "staffToken"
    },
    "transferId": {
      "name": "transferId",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "marketSendTransfer": {
    "staffToken": {
      "name": "staffToken"
    },
    "transferId": {
      "name": "transferId",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "marketReceiveTransfer": {
    "staffToken": {
      "name": "staffToken"
    },
    "transferId": {
      "name": "transferId",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "lines": {
      "lineId": {
        "name": "lineId",
        "required": true,
        "type": "number",
        "step": "any"
      },
      "receivedQty": {
        "name": "receivedQty",
        "required": true,
        "type": "number",
        "step": "any"
      },
      "diffReason": {
        "name": "diffReason"
      }
    }
  },
  "marketCancelTransfer": {
    "staffToken": {
      "name": "staffToken"
    },
    "transferId": {
      "name": "transferId",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "setHeroImage": {
    "staffToken": {
      "name": "staffToken"
    },
    "image": {
      "dataBase64": {
        "name": "dataBase64",
        "required": true
      },
      "mimeType": {
        "name": "mimeType",
        "required": true
      }
    }
  },
  "removeHeroImage": {
    "staffToken": {
      "name": "staffToken"
    }
  },
  "setLogoImage": {
    "staffToken": {
      "name": "staffToken"
    },
    "image": {
      "dataBase64": {
        "name": "dataBase64",
        "required": true
      },
      "mimeType": {
        "name": "mimeType",
        "required": true
      }
    }
  },
  "removeLogoImage": {
    "staffToken": {
      "name": "staffToken"
    }
  },
  "setOrderScreenBgImage": {
    "staffToken": {
      "name": "staffToken"
    },
    "image": {
      "dataBase64": {
        "name": "dataBase64",
        "required": true
      },
      "mimeType": {
        "name": "mimeType",
        "required": true
      }
    }
  },
  "removeOrderScreenBgImage": {
    "staffToken": {
      "name": "staffToken"
    }
  },
  "setOrderScreenMascotImage": {
    "staffToken": {
      "name": "staffToken"
    },
    "image": {
      "dataBase64": {
        "name": "dataBase64",
        "required": true
      },
      "mimeType": {
        "name": "mimeType",
        "required": true
      }
    }
  },
  "removeOrderScreenMascotImage": {
    "staffToken": {
      "name": "staffToken"
    }
  },
  "listHeroSlides": {
    "lang": {
      "name": "lang"
    }
  },
  "listAdminHeroSlides": {
    "staffToken": {
      "name": "staffToken"
    }
  },
  "createHeroSlide": {
    "staffToken": {
      "name": "staffToken"
    },
    "title": {
      "name": "title",
      "required": true
    },
    "subtitle": {
      "name": "subtitle"
    },
    "titleFr": {
      "name": "titleFr"
    },
    "titleEs": {
      "name": "titleEs"
    },
    "titleEn": {
      "name": "titleEn"
    },
    "subtitleFr": {
      "name": "subtitleFr"
    },
    "subtitleEs": {
      "name": "subtitleEs"
    },
    "subtitleEn": {
      "name": "subtitleEn"
    },
    "itemKey": {
      "name": "itemKey"
    }
  },
  "updateHeroSlide": {
    "staffToken": {
      "name": "staffToken"
    },
    "title": {
      "name": "title",
      "required": true
    },
    "subtitle": {
      "name": "subtitle"
    },
    "titleFr": {
      "name": "titleFr"
    },
    "titleEs": {
      "name": "titleEs"
    },
    "titleEn": {
      "name": "titleEn"
    },
    "subtitleFr": {
      "name": "subtitleFr"
    },
    "subtitleEs": {
      "name": "subtitleEs"
    },
    "subtitleEn": {
      "name": "subtitleEn"
    },
    "itemKey": {
      "name": "itemKey"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "active": {
      "name": "active",
      "type": "checkbox"
    }
  },
  "setHeroSlideImage": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "image": {
      "dataBase64": {
        "name": "dataBase64",
        "required": true
      },
      "mimeType": {
        "name": "mimeType",
        "required": true
      }
    }
  },
  "removeHeroSlideImage": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "deleteHeroSlide": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "reorderHeroSlides": {
    "staffToken": {
      "name": "staffToken"
    },
    "ids": {
      "name": "ids",
      "type": "number",
      "step": "any"
    }
  },
  "setHeroSlideActive": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "active": {
      "name": "active",
      "required": true,
      "type": "checkbox"
    }
  },
  "listPromoStories": {},
  "listAdminPromoStories": {
    "staffToken": {
      "name": "staffToken"
    }
  },
  "createPromoStory": {
    "staffToken": {
      "name": "staffToken"
    },
    "title": {
      "name": "title",
      "required": true
    },
    "text": {
      "name": "text"
    },
    "itemKey": {
      "name": "itemKey"
    },
    "startsAt": {
      "name": "startsAt"
    },
    "endsAt": {
      "name": "endsAt"
    }
  },
  "updatePromoStory": {
    "staffToken": {
      "name": "staffToken"
    },
    "title": {
      "name": "title",
      "required": true
    },
    "text": {
      "name": "text"
    },
    "itemKey": {
      "name": "itemKey"
    },
    "startsAt": {
      "name": "startsAt"
    },
    "endsAt": {
      "name": "endsAt"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "active": {
      "name": "active",
      "type": "checkbox"
    }
  },
  "setPromoStoryImage": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "image": {
      "dataBase64": {
        "name": "dataBase64",
        "required": true
      },
      "mimeType": {
        "name": "mimeType",
        "required": true
      }
    }
  },
  "removePromoStoryImage": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "deletePromoStory": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "reorderPromoStories": {
    "staffToken": {
      "name": "staffToken"
    },
    "ids": {
      "name": "ids",
      "type": "number",
      "step": "any"
    }
  },
  "setPromoStoryActive": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "active": {
      "name": "active",
      "required": true,
      "type": "checkbox"
    }
  },
  "listPromotions": {
    "staffToken": {
      "name": "staffToken"
    },
    "lang": {
      "name": "lang"
    }
  },
  "createPromotion": {
    "staffToken": {
      "name": "staffToken"
    },
    "code": {
      "name": "code",
      "required": true
    },
    "kind": {
      "name": "kind",
      "required": true
    },
    "percent": {
      "name": "percent",
      "type": "number",
      "step": "any"
    },
    "itemKey": {
      "name": "itemKey"
    },
    "itemKeys": {
      "name": "itemKeys"
    },
    "buyQty": {
      "name": "buyQty",
      "type": "number",
      "step": "any"
    },
    "getQty": {
      "name": "getQty",
      "type": "number",
      "step": "any"
    },
    "minSubtotal": {
      "name": "minSubtotal",
      "type": "number",
      "step": "any"
    },
    "startsAt": {
      "name": "startsAt"
    },
    "endsAt": {
      "name": "endsAt"
    }
  },
  "updatePromotion": {
    "staffToken": {
      "name": "staffToken"
    },
    "code": {
      "name": "code",
      "required": true
    },
    "kind": {
      "name": "kind",
      "required": true
    },
    "percent": {
      "name": "percent",
      "type": "number",
      "step": "any"
    },
    "itemKey": {
      "name": "itemKey"
    },
    "itemKeys": {
      "name": "itemKeys"
    },
    "buyQty": {
      "name": "buyQty",
      "type": "number",
      "step": "any"
    },
    "getQty": {
      "name": "getQty",
      "type": "number",
      "step": "any"
    },
    "minSubtotal": {
      "name": "minSubtotal",
      "type": "number",
      "step": "any"
    },
    "startsAt": {
      "name": "startsAt"
    },
    "endsAt": {
      "name": "endsAt"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "active": {
      "name": "active",
      "required": true,
      "type": "checkbox"
    }
  },
  "deletePromotion": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "createPromoBatch": {
    "staffToken": {
      "name": "staffToken"
    },
    "name": {
      "name": "name",
      "required": true
    },
    "percent": {
      "name": "percent",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "quantity": {
      "name": "quantity",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "prefix": {
      "name": "prefix",
      "required": true
    },
    "minSubtotal": {
      "name": "minSubtotal",
      "type": "number",
      "step": "any"
    },
    "startsAt": {
      "name": "startsAt"
    },
    "endsAt": {
      "name": "endsAt"
    },
    "cardText": {
      "name": "cardText"
    }
  },
  "listPromoBatches": {
    "staffToken": {
      "name": "staffToken"
    }
  },
  "setPromoBatchActive": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "active": {
      "name": "active",
      "required": true,
      "type": "checkbox"
    }
  },
  "downloadPromoBatchPdf": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "lang": {
      "name": "lang"
    }
  },
  "downloadPromoBatchCsv": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "validateCoupon": {
    "code": {
      "name": "code",
      "required": true
    },
    "subtotal": {
      "name": "subtotal",
      "type": "number",
      "step": "any"
    },
    "lang": {
      "name": "lang"
    }
  },
  "quoteDelivery": {
    "branch": {
      "name": "branch",
      "required": true
    },
    "address": {
      "name": "address",
      "required": true
    },
    "postalCode": {
      "name": "postalCode",
      "required": true
    },
    "phone": {
      "name": "phone"
    }
  },
  "getCartSuggestions": {
    "branch": {
      "name": "branch",
      "required": true
    },
    "items": {
      "name": "items"
    }
  },
  "suggestAddresses": {
    "query": {
      "name": "query",
      "required": true
    }
  },
  "resolveAddress": {
    "placeId": {
      "name": "placeId",
      "required": true
    }
  },
  "createOrder": {
    "key": {
      "name": "key",
      "required": true
    },
    "branch": {
      "name": "branch",
      "required": true
    },
    "name": {
      "name": "name",
      "required": true
    },
    "phone": {
      "name": "phone",
      "required": true
    },
    "items": {
      "product": {
        "name": "product",
        "required": true,
        "type": "number",
        "step": "any"
      },
      "variant": {
        "name": "variant",
        "required": true
      },
      "options": {
        "name": "options"
      },
      "count": {
        "name": "count",
        "required": true,
        "type": "number",
        "step": "any"
      },
      "custom": {
        "name": "custom"
      },
      "picks": {
        "name": "picks"
      }
    },
    "marketItems": {
      "name": "marketItems"
    },
    "pickupTime": {
      "name": "pickupTime"
    },
    "tipPercent": {
      "name": "tipPercent",
      "type": "number",
      "step": "any"
    },
    "fulfillment": {
      "name": "fulfillment"
    },
    "deliveryMode": {
      "name": "deliveryMode"
    },
    "deliveryAddress": {
      "name": "deliveryAddress"
    },
    "deliveryPostalCode": {
      "name": "deliveryPostalCode"
    },
    "deliveryUnit": {
      "name": "deliveryUnit"
    },
    "deliveryHandoff": {
      "name": "deliveryHandoff"
    },
    "deliveryAccessCode": {
      "name": "deliveryAccessCode"
    },
    "deliveryNotes": {
      "name": "deliveryNotes"
    },
    "couponCode": {
      "name": "couponCode"
    },
    "lang": {
      "name": "lang"
    },
    "profileKey": {
      "name": "profileKey"
    },
    "accountToken": {
      "name": "accountToken"
    },
    "creditToUse": {
      "name": "creditToUse",
      "type": "number",
      "step": "any"
    }
  },
  "getStripeStatus": {},
  "getSmsSettings": {
    "staffToken": {
      "name": "staffToken"
    }
  },
  "listSmsLog": {
    "staffToken": {
      "name": "staffToken"
    },
    "limit": {
      "name": "limit",
      "type": "number",
      "step": "any"
    },
    "offset": {
      "name": "offset",
      "type": "number",
      "step": "any"
    }
  },
  "updateSmsSettings": {
    "staffToken": {
      "name": "staffToken"
    },
    "enabled": {
      "name": "enabled",
      "required": true,
      "type": "checkbox"
    },
    "accountSid": {
      "name": "accountSid"
    },
    "authToken": {
      "name": "authToken"
    },
    "clearAuthToken": {
      "name": "clearAuthToken",
      "type": "checkbox"
    },
    "fromNumber": {
      "name": "fromNumber"
    },
    "publicUrl": {
      "name": "publicUrl"
    },
    "events": {
      "received": {
        "name": "received",
        "required": true,
        "type": "checkbox"
      },
      "preparing": {
        "name": "preparing",
        "required": true,
        "type": "checkbox"
      },
      "ready": {
        "name": "ready",
        "required": true,
        "type": "checkbox"
      },
      "onWay": {
        "name": "onWay",
        "required": true,
        "type": "checkbox"
      },
      "arrived": {
        "name": "arrived",
        "required": true,
        "type": "checkbox"
      },
      "delivered": {
        "name": "delivered",
        "required": true,
        "type": "checkbox"
      }
    }
  },
  "getWhatsappConnectConfig": {
    "staffToken": {
      "name": "staffToken"
    }
  },
  "completeWhatsappEmbeddedSignup": {
    "staffToken": {
      "name": "staffToken"
    },
    "code": {
      "name": "code",
      "required": true
    },
    "wabaId": {
      "name": "wabaId"
    },
    "phoneNumberId": {
      "name": "phoneNumberId"
    }
  },
  "getWhatsappConnectionStatus": {
    "staffToken": {
      "name": "staffToken"
    }
  },
  "getKitchenSound": {
    "staffToken": {
      "name": "staffToken"
    }
  },
  "setKitchenSound": {
    "staffToken": {
      "name": "staffToken"
    },
    "sound": {
      "name": "sound",
      "required": true
    }
  },
  "uploadKitchenSound": {
    "staffToken": {
      "name": "staffToken"
    },
    "audio": {
      "dataBase64": {
        "name": "dataBase64",
        "required": true
      },
      "mimeType": {
        "name": "mimeType",
        "required": true
      },
      "fileName": {
        "name": "fileName"
      }
    }
  },
  "removeKitchenSound": {
    "staffToken": {
      "name": "staffToken"
    }
  },
  "sendTestSms": {
    "staffToken": {
      "name": "staffToken"
    },
    "phone": {
      "name": "phone",
      "required": true
    },
    "lang": {
      "name": "lang"
    }
  },
  "courierArrivedNotice": {
    "staffToken": {
      "name": "staffToken"
    },
    "orderId": {
      "name": "orderId",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "courierId": {
      "name": "courierId",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "lang": {
      "name": "lang"
    }
  },
  "startCardPayment": {
    "key": {
      "name": "key",
      "required": true
    },
    "branch": {
      "name": "branch",
      "required": true
    },
    "name": {
      "name": "name",
      "required": true
    },
    "phone": {
      "name": "phone",
      "required": true
    },
    "items": {
      "product": {
        "name": "product",
        "required": true,
        "type": "number",
        "step": "any"
      },
      "variant": {
        "name": "variant",
        "required": true
      },
      "options": {
        "name": "options"
      },
      "count": {
        "name": "count",
        "required": true,
        "type": "number",
        "step": "any"
      },
      "custom": {
        "name": "custom"
      },
      "picks": {
        "name": "picks"
      }
    },
    "marketItems": {
      "name": "marketItems"
    },
    "pickupTime": {
      "name": "pickupTime"
    },
    "tipPercent": {
      "name": "tipPercent",
      "type": "number",
      "step": "any"
    },
    "fulfillment": {
      "name": "fulfillment"
    },
    "deliveryMode": {
      "name": "deliveryMode"
    },
    "deliveryAddress": {
      "name": "deliveryAddress"
    },
    "deliveryPostalCode": {
      "name": "deliveryPostalCode"
    },
    "deliveryUnit": {
      "name": "deliveryUnit"
    },
    "deliveryHandoff": {
      "name": "deliveryHandoff"
    },
    "deliveryAccessCode": {
      "name": "deliveryAccessCode"
    },
    "deliveryNotes": {
      "name": "deliveryNotes"
    },
    "couponCode": {
      "name": "couponCode"
    },
    "lang": {
      "name": "lang"
    },
    "profileKey": {
      "name": "profileKey"
    },
    "accountToken": {
      "name": "accountToken"
    },
    "creditToUse": {
      "name": "creditToUse",
      "type": "number",
      "step": "any"
    }
  },
  "confirmCardPayment": {
    "key": {
      "name": "key",
      "required": true
    }
  },
  "startEmbeddedCardPayment": {
    "key": {
      "name": "key",
      "required": true
    },
    "branch": {
      "name": "branch",
      "required": true
    },
    "name": {
      "name": "name",
      "required": true
    },
    "phone": {
      "name": "phone",
      "required": true
    },
    "items": {
      "product": {
        "name": "product",
        "required": true,
        "type": "number",
        "step": "any"
      },
      "variant": {
        "name": "variant",
        "required": true
      },
      "options": {
        "name": "options"
      },
      "count": {
        "name": "count",
        "required": true,
        "type": "number",
        "step": "any"
      },
      "custom": {
        "name": "custom"
      },
      "picks": {
        "name": "picks"
      }
    },
    "marketItems": {
      "name": "marketItems"
    },
    "pickupTime": {
      "name": "pickupTime"
    },
    "tipPercent": {
      "name": "tipPercent",
      "type": "number",
      "step": "any"
    },
    "fulfillment": {
      "name": "fulfillment"
    },
    "deliveryMode": {
      "name": "deliveryMode"
    },
    "deliveryAddress": {
      "name": "deliveryAddress"
    },
    "deliveryPostalCode": {
      "name": "deliveryPostalCode"
    },
    "deliveryUnit": {
      "name": "deliveryUnit"
    },
    "deliveryHandoff": {
      "name": "deliveryHandoff"
    },
    "deliveryAccessCode": {
      "name": "deliveryAccessCode"
    },
    "deliveryNotes": {
      "name": "deliveryNotes"
    },
    "couponCode": {
      "name": "couponCode"
    },
    "lang": {
      "name": "lang"
    },
    "profileKey": {
      "name": "profileKey"
    },
    "accountToken": {
      "name": "accountToken"
    },
    "creditToUse": {
      "name": "creditToUse",
      "type": "number",
      "step": "any"
    },
    "saveCard": {
      "name": "saveCard",
      "type": "checkbox"
    }
  },
  "confirmEmbeddedCardPayment": {
    "key": {
      "name": "key",
      "required": true
    }
  },
  "getWallet": {
    "profileKey": {
      "name": "profileKey",
      "required": true
    }
  },
  "saveCustomerProfile": {
    "profileKey": {
      "name": "profileKey",
      "required": true
    },
    "name": {
      "name": "name",
      "required": true
    },
    "phone": {
      "name": "phone",
      "required": true
    },
    "email": {
      "name": "email"
    }
  },
  "addWalletCard": {
    "profileKey": {
      "name": "profileKey",
      "required": true
    },
    "lang": {
      "name": "lang"
    }
  },
  "startWalletCardSetup": {
    "token": {
      "name": "token",
      "required": true
    }
  },
  "confirmWalletCardSetup": {
    "token": {
      "name": "token",
      "required": true
    },
    "setupIntentId": {
      "name": "setupIntentId",
      "required": true
    }
  },
  "removeWalletCard": {
    "profileKey": {
      "name": "profileKey",
      "required": true
    },
    "paymentMethodId": {
      "name": "paymentMethodId",
      "required": true
    }
  },
  "setDefaultWalletCard": {
    "profileKey": {
      "name": "profileKey",
      "required": true
    },
    "paymentMethodId": {
      "name": "paymentMethodId",
      "required": true
    }
  },
  "payWithSavedCard": {
    "key": {
      "name": "key",
      "required": true
    },
    "branch": {
      "name": "branch",
      "required": true
    },
    "name": {
      "name": "name",
      "required": true
    },
    "phone": {
      "name": "phone",
      "required": true
    },
    "items": {
      "product": {
        "name": "product",
        "required": true,
        "type": "number",
        "step": "any"
      },
      "variant": {
        "name": "variant",
        "required": true
      },
      "options": {
        "name": "options"
      },
      "count": {
        "name": "count",
        "required": true,
        "type": "number",
        "step": "any"
      },
      "custom": {
        "name": "custom"
      },
      "picks": {
        "name": "picks"
      }
    },
    "marketItems": {
      "name": "marketItems"
    },
    "pickupTime": {
      "name": "pickupTime"
    },
    "tipPercent": {
      "name": "tipPercent",
      "type": "number",
      "step": "any"
    },
    "fulfillment": {
      "name": "fulfillment"
    },
    "deliveryMode": {
      "name": "deliveryMode"
    },
    "deliveryAddress": {
      "name": "deliveryAddress"
    },
    "deliveryPostalCode": {
      "name": "deliveryPostalCode"
    },
    "deliveryUnit": {
      "name": "deliveryUnit"
    },
    "deliveryHandoff": {
      "name": "deliveryHandoff"
    },
    "deliveryAccessCode": {
      "name": "deliveryAccessCode"
    },
    "deliveryNotes": {
      "name": "deliveryNotes"
    },
    "couponCode": {
      "name": "couponCode"
    },
    "lang": {
      "name": "lang"
    },
    "profileKey": {
      "name": "profileKey",
      "required": true
    },
    "accountToken": {
      "name": "accountToken"
    },
    "creditToUse": {
      "name": "creditToUse",
      "type": "number",
      "step": "any"
    },
    "paymentMethodId": {
      "name": "paymentMethodId",
      "required": true
    }
  },
  "confirmSavedCardPayment": {
    "key": {
      "name": "key",
      "required": true
    }
  },
  "getOrderStatus": {
    "key": {
      "name": "key",
      "required": true
    }
  },
  "cancelOrder": {
    "key": {
      "name": "key",
      "required": true
    }
  },
  "getMyOrders": {
    "keys": {
      "name": "keys"
    }
  },
  "listKitchenOrders": {
    "staffToken": {
      "name": "staffToken"
    },
    "branch": {
      "name": "branch",
      "required": true
    },
    "limit": {
      "name": "limit",
      "type": "number",
      "step": "any"
    }
  },
  "listRecentOrders": {
    "staffToken": {
      "name": "staffToken"
    },
    "limit": {
      "name": "limit",
      "type": "number",
      "step": "any"
    },
    "branch": {
      "name": "branch"
    }
  },
  "searchOrders": {
    "staffToken": {
      "name": "staffToken"
    },
    "query": {
      "name": "query",
      "required": true
    }
  },
  "listUnpaidOrders": {
    "staffToken": {
      "name": "staffToken"
    }
  },
  "annulUnpaidOrder": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "listKitchenHistory": {
    "staffToken": {
      "name": "staffToken"
    },
    "branch": {
      "name": "branch"
    },
    "from": {
      "name": "from",
      "required": true
    },
    "to": {
      "name": "to",
      "required": true
    }
  },
  "getAdminOrderDetail": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "setMarketPicking": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "advanceStage": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "from": {
      "name": "from",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "acceptOrder": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "minutes": {
      "name": "minutes",
      "type": "number",
      "step": "any"
    }
  },
  "markOrderReady": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "markOrderPickedUp": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "confirmNumber": {
      "name": "confirmNumber",
      "type": "number",
      "step": "any"
    }
  },
  "extendOrderTime": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "minutes": {
      "name": "minutes"
    }
  },
  "markOrderPrinted": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "updateMenuItem": {
    "staffToken": {
      "name": "staffToken"
    },
    "draft": {
      "name": "draft",
      "type": "checkbox"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "name": {
      "name": "name",
      "required": true
    },
    "description": {
      "name": "description"
    },
    "category": {
      "name": "category",
      "required": true
    },
    "available": {
      "name": "available",
      "required": true,
      "type": "checkbox"
    },
    "variants": {
      "label": {
        "name": "label",
        "required": true
      },
      "cents": {
        "name": "cents",
        "required": true,
        "type": "number",
        "step": "any"
      }
    },
    "choices": {
      "name": "choices"
    },
    "translations": {
      "name": "translations"
    },
    "branchPrices": {
      "name": "branchPrices"
    },
    "fulfillmentPrices": {
      "name": "fulfillmentPrices"
    },
    "promoPrice": {
      "name": "promoPrice"
    },
    "costCents": {
      "name": "costCents",
      "type": "number",
      "step": "any"
    },
    "internalCode": {
      "name": "internalCode"
    },
    "orderLimit": {
      "name": "orderLimit",
      "type": "number",
      "step": "any"
    },
    "prepMinutes": {
      "name": "prepMinutes",
      "type": "number",
      "step": "any"
    }
  },
  "getMenuItemAdminDetails": {
    "staffToken": {
      "name": "staffToken"
    },
    "draft": {
      "name": "draft",
      "type": "checkbox"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "createMenuItem": {
    "staffToken": {
      "name": "staffToken"
    },
    "draft": {
      "name": "draft",
      "type": "checkbox"
    },
    "name": {
      "name": "name",
      "required": true
    },
    "category": {
      "name": "category",
      "required": true
    },
    "description": {
      "name": "description"
    },
    "variants": {
      "label": {
        "name": "label",
        "required": true
      },
      "cents": {
        "name": "cents",
        "required": true,
        "type": "number",
        "step": "any"
      }
    },
    "choices": {
      "name": "choices"
    },
    "translations": {
      "name": "translations"
    },
    "branchPrices": {
      "name": "branchPrices"
    },
    "fulfillmentPrices": {
      "name": "fulfillmentPrices"
    },
    "promoPrice": {
      "name": "promoPrice"
    },
    "costCents": {
      "name": "costCents",
      "type": "number",
      "step": "any"
    },
    "internalCode": {
      "name": "internalCode"
    },
    "orderLimit": {
      "name": "orderLimit",
      "type": "number",
      "step": "any"
    },
    "prepMinutes": {
      "name": "prepMinutes",
      "type": "number",
      "step": "any"
    }
  },
  "deleteMenuItem": {
    "staffToken": {
      "name": "staffToken"
    },
    "draft": {
      "name": "draft",
      "type": "checkbox"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "listModifierGroups": {
    "staffToken": {
      "name": "staffToken"
    },
    "draft": {
      "name": "draft",
      "type": "checkbox"
    }
  },
  "createModifierGroup": {
    "staffToken": {
      "name": "staffToken"
    },
    "draft": {
      "name": "draft",
      "type": "checkbox"
    },
    "internalName": {
      "name": "internalName",
      "required": true
    },
    "title": {
      "name": "title",
      "required": true
    },
    "description": {
      "name": "description"
    },
    "group": {
      "required": {
        "name": "required",
        "type": "checkbox"
      },
      "multi": {
        "name": "multi",
        "type": "checkbox"
      },
      "min": {
        "name": "min",
        "type": "number",
        "step": "any"
      },
      "max": {
        "name": "max",
        "type": "number",
        "step": "any"
      },
      "repeat": {
        "name": "repeat",
        "type": "checkbox"
      },
      "maxPerOption": {
        "name": "maxPerOption",
        "type": "number",
        "step": "any"
      },
      "defaults": {
        "name": "defaults"
      },
      "freeIncluded": {
        "name": "freeIncluded",
        "type": "number",
        "step": "any"
      },
      "options": {
        "name": "options"
      }
    }
  },
  "updateModifierGroup": {
    "staffToken": {
      "name": "staffToken"
    },
    "draft": {
      "name": "draft",
      "type": "checkbox"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "internalName": {
      "name": "internalName",
      "required": true
    },
    "title": {
      "name": "title",
      "required": true
    },
    "description": {
      "name": "description"
    },
    "group": {
      "required": {
        "name": "required",
        "type": "checkbox"
      },
      "multi": {
        "name": "multi",
        "type": "checkbox"
      },
      "min": {
        "name": "min",
        "type": "number",
        "step": "any"
      },
      "max": {
        "name": "max",
        "type": "number",
        "step": "any"
      },
      "repeat": {
        "name": "repeat",
        "type": "checkbox"
      },
      "maxPerOption": {
        "name": "maxPerOption",
        "type": "number",
        "step": "any"
      },
      "defaults": {
        "name": "defaults"
      },
      "freeIncluded": {
        "name": "freeIncluded",
        "type": "number",
        "step": "any"
      },
      "options": {
        "name": "options"
      }
    }
  },
  "deleteModifierGroup": {
    "staffToken": {
      "name": "staffToken"
    },
    "draft": {
      "name": "draft",
      "type": "checkbox"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "getMenuDraftState": {
    "staffToken": {
      "name": "staffToken"
    }
  },
  "startMenuDraft": {
    "staffToken": {
      "name": "staffToken"
    }
  },
  "getMenuDraft": {
    "staffToken": {
      "name": "staffToken"
    }
  },
  "publishMenuDraft": {
    "staffToken": {
      "name": "staffToken"
    }
  },
  "discardMenuDraft": {
    "staffToken": {
      "name": "staffToken"
    }
  },
  "scheduleMenuDraft": {
    "staffToken": {
      "name": "staffToken"
    },
    "publishAtLocal": {
      "name": "publishAtLocal",
      "required": true
    }
  },
  "cancelMenuDraftSchedule": {
    "staffToken": {
      "name": "staffToken"
    }
  },
  "listMenuVersions": {
    "staffToken": {
      "name": "staffToken"
    }
  },
  "getMenuVersion": {
    "staffToken": {
      "name": "staffToken"
    },
    "versionId": {
      "name": "versionId",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "restoreMenuVersion": {
    "staffToken": {
      "name": "staffToken"
    },
    "versionId": {
      "name": "versionId",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "force": {
      "name": "force",
      "type": "checkbox"
    }
  },
  "listScheduledMenus": {
    "staffToken": {
      "name": "staffToken"
    }
  },
  "createScheduledMenu": {
    "staffToken": {
      "name": "staffToken"
    },
    "name": {
      "name": "name",
      "required": true
    }
  },
  "updateScheduledMenu": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "name": {
      "name": "name",
      "required": true
    },
    "active": {
      "name": "active",
      "required": true,
      "type": "checkbox"
    },
    "branches": {
      "name": "branches"
    },
    "categories": {
      "name": "categories"
    },
    "schedule": {
      "days": {
        "name": "days"
      },
      "exceptions": {
        "date": {
          "name": "date",
          "required": true
        },
        "off": {
          "name": "off",
          "required": true,
          "type": "checkbox"
        },
        "bands": {
          "start": {
            "name": "start",
            "required": true
          },
          "end": {
            "name": "end",
            "required": true
          }
        }
      }
    },
    "items": {
      "itemKey": {
        "name": "itemKey",
        "required": true
      },
      "exclusive": {
        "name": "exclusive",
        "required": true,
        "type": "checkbox"
      }
    }
  },
  "deleteScheduledMenu": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "listMenuCategories": {
    "staffToken": {
      "name": "staffToken"
    },
    "draft": {
      "name": "draft",
      "type": "checkbox"
    }
  },
  "createMenuCategory": {
    "staffToken": {
      "name": "staffToken"
    },
    "draft": {
      "name": "draft",
      "type": "checkbox"
    },
    "name": {
      "name": "name",
      "required": true
    }
  },
  "renameMenuCategory": {
    "staffToken": {
      "name": "staffToken"
    },
    "draft": {
      "name": "draft",
      "type": "checkbox"
    },
    "from": {
      "name": "from",
      "required": true
    },
    "to": {
      "name": "to",
      "required": true
    }
  },
  "moveMenuCategory": {
    "staffToken": {
      "name": "staffToken"
    },
    "draft": {
      "name": "draft",
      "type": "checkbox"
    },
    "name": {
      "name": "name",
      "required": true
    },
    "direction": {
      "name": "direction",
      "required": true
    }
  },
  "reorderMenuItems": {
    "staffToken": {
      "name": "staffToken"
    },
    "draft": {
      "name": "draft",
      "type": "checkbox"
    },
    "orderedIds": {
      "name": "orderedIds",
      "type": "number",
      "step": "any"
    }
  },
  "setMenuCategoryVisible": {
    "staffToken": {
      "name": "staffToken"
    },
    "draft": {
      "name": "draft",
      "type": "checkbox"
    },
    "name": {
      "name": "name",
      "required": true
    },
    "visible": {
      "name": "visible",
      "required": true,
      "type": "checkbox"
    }
  },
  "deleteMenuCategory": {
    "staffToken": {
      "name": "staffToken"
    },
    "draft": {
      "name": "draft",
      "type": "checkbox"
    },
    "name": {
      "name": "name",
      "required": true
    }
  },
  "assignDishesToCategory": {
    "staffToken": {
      "name": "staffToken"
    },
    "draft": {
      "name": "draft",
      "type": "checkbox"
    },
    "category": {
      "name": "category",
      "required": true
    },
    "dishIds": {
      "name": "dishIds",
      "type": "number",
      "step": "any"
    }
  },
  "removeDishFromCategory": {
    "staffToken": {
      "name": "staffToken"
    },
    "draft": {
      "name": "draft",
      "type": "checkbox"
    },
    "category": {
      "name": "category",
      "required": true
    },
    "dishId": {
      "name": "dishId",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "setMenuItemPhoto": {
    "staffToken": {
      "name": "staffToken"
    },
    "draft": {
      "name": "draft",
      "type": "checkbox"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "image": {
      "dataBase64": {
        "name": "dataBase64",
        "required": true
      },
      "mimeType": {
        "name": "mimeType",
        "required": true
      }
    }
  },
  "removeMenuItemPhoto": {
    "staffToken": {
      "name": "staffToken"
    },
    "draft": {
      "name": "draft",
      "type": "checkbox"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "setMenuItemVariantPhoto": {
    "staffToken": {
      "name": "staffToken"
    },
    "draft": {
      "name": "draft",
      "type": "checkbox"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "variant": {
      "name": "variant",
      "required": true
    },
    "image": {
      "dataBase64": {
        "name": "dataBase64",
        "required": true
      },
      "mimeType": {
        "name": "mimeType",
        "required": true
      }
    }
  },
  "removeMenuItemVariantPhoto": {
    "staffToken": {
      "name": "staffToken"
    },
    "draft": {
      "name": "draft",
      "type": "checkbox"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "variant": {
      "name": "variant",
      "required": true
    }
  },
  "setMenuItemChoicePhoto": {
    "staffToken": {
      "name": "staffToken"
    },
    "draft": {
      "name": "draft",
      "type": "checkbox"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "group": {
      "name": "group",
      "required": true
    },
    "option": {
      "name": "option",
      "required": true
    },
    "image": {
      "dataBase64": {
        "name": "dataBase64",
        "required": true
      },
      "mimeType": {
        "name": "mimeType",
        "required": true
      }
    }
  },
  "removeMenuItemChoicePhoto": {
    "staffToken": {
      "name": "staffToken"
    },
    "draft": {
      "name": "draft",
      "type": "checkbox"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "group": {
      "name": "group",
      "required": true
    },
    "option": {
      "name": "option",
      "required": true
    }
  },
  "setMenuItemBranchAvailability": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "branch": {
      "name": "branch",
      "required": true
    },
    "available": {
      "name": "available",
      "required": true,
      "type": "checkbox"
    }
  },
  "setMenuItemOptionAvailability": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "branch": {
      "name": "branch",
      "required": true
    },
    "group": {
      "name": "group",
      "required": true
    },
    "option": {
      "name": "option",
      "required": true
    },
    "available": {
      "name": "available",
      "required": true,
      "type": "checkbox"
    }
  },
  "getKitchenAvailability": {
    "staffToken": {
      "name": "staffToken"
    },
    "branch": {
      "name": "branch",
      "required": true
    }
  },
  "setKitchenSoldOut": {
    "staffToken": {
      "name": "staffToken"
    },
    "branch": {
      "name": "branch",
      "required": true
    },
    "target": {
      "name": "target",
      "required": true
    },
    "itemKey": {
      "name": "itemKey",
      "required": true
    },
    "group": {
      "name": "group"
    },
    "option": {
      "name": "option"
    },
    "mode": {
      "name": "mode",
      "required": true
    },
    "untilTime": {
      "name": "untilTime"
    }
  },
  "offerItemSwap": {
    "staffToken": {
      "name": "staffToken"
    },
    "orderId": {
      "name": "orderId",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "lineIndex": {
      "name": "lineIndex",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "selectionIndex": {
      "name": "selectionIndex",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "offeredOptions": {
      "name": "offeredOptions"
    },
    "soldOutMode": {
      "name": "soldOutMode"
    },
    "soldOutUntilTime": {
      "name": "soldOutUntilTime"
    }
  },
  "answerItemSwap": {
    "key": {
      "name": "key",
      "required": true
    },
    "lineIndex": {
      "name": "lineIndex",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "choice": {
      "name": "choice"
    }
  },
  "refundOrderItem": {
    "staffToken": {
      "name": "staffToken"
    },
    "orderId": {
      "name": "orderId",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "lineIndex": {
      "name": "lineIndex",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "resolveSwapTimeout": {
    "staffToken": {
      "name": "staffToken"
    },
    "orderId": {
      "name": "orderId",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "lineIndex": {
      "name": "lineIndex",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "decision": {
      "name": "decision",
      "required": true
    }
  },
  "listCouriers": {
    "staffToken": {
      "name": "staffToken"
    }
  },
  "addCourier": {
    "staffToken": {
      "name": "staffToken"
    },
    "name": {
      "name": "name",
      "required": true
    },
    "phone": {
      "name": "phone",
      "required": true
    }
  },
  "setCourierActive": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "active": {
      "name": "active",
      "required": true,
      "type": "checkbox"
    }
  },
  "listAvailableDeliveries": {
    "staffToken": {
      "name": "staffToken"
    }
  },
  "listCourierDeliveries": {
    "staffToken": {
      "name": "staffToken"
    },
    "courierId": {
      "name": "courierId",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "claimDelivery": {
    "staffToken": {
      "name": "staffToken"
    },
    "orderId": {
      "name": "orderId",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "courierId": {
      "name": "courierId",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "assignDelivery": {
    "staffToken": {
      "name": "staffToken"
    },
    "orderId": {
      "name": "orderId",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "courierId": {
      "name": "courierId",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "setDeliveryStatus": {
    "staffToken": {
      "name": "staffToken"
    },
    "orderId": {
      "name": "orderId",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "courierId": {
      "name": "courierId",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "step": {
      "name": "step",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "submitDeliveryPhoto": {
    "staffToken": {
      "name": "staffToken"
    },
    "orderId": {
      "name": "orderId",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "courierId": {
      "name": "courierId",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "image": {
      "dataBase64": {
        "name": "dataBase64",
        "required": true
      },
      "mimeType": {
        "name": "mimeType",
        "required": true
      }
    }
  },
  "updateCourierLocation": {
    "staffToken": {
      "name": "staffToken"
    },
    "orderId": {
      "name": "orderId",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "courierId": {
      "name": "courierId",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "lat": {
      "name": "lat",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "lng": {
      "name": "lng",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "getSalesReport": {
    "staffToken": {
      "name": "staffToken"
    },
    "period": {
      "name": "period",
      "required": true
    },
    "anchor": {
      "name": "anchor",
      "required": true
    },
    "lang": {
      "name": "lang"
    }
  },
  "getDemandForecast": {
    "staffToken": {
      "name": "staffToken"
    },
    "branch": {
      "name": "branch"
    }
  },
  "downloadSalesReportPdf": {
    "staffToken": {
      "name": "staffToken"
    },
    "period": {
      "name": "period",
      "required": true
    },
    "anchor": {
      "name": "anchor",
      "required": true
    },
    "lang": {
      "name": "lang"
    }
  },
  "downloadMonthlyStatementPdf": {
    "staffToken": {
      "name": "staffToken"
    },
    "year": {
      "name": "year",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "month": {
      "name": "month",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "branch": {
      "name": "branch",
      "required": true
    }
  },
  "listMonthlyStatements": {
    "staffToken": {
      "name": "staffToken"
    }
  },
  "downloadStoredStatementPdf": {
    "staffToken": {
      "name": "staffToken"
    },
    "statementId": {
      "name": "statementId",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "generateMonthlyStatements": {
    "staffToken": {
      "name": "staffToken"
    },
    "year": {
      "name": "year",
      "type": "number",
      "step": "any"
    },
    "month": {
      "name": "month",
      "type": "number",
      "step": "any"
    }
  },
  "setStatementEmailRecipients": {
    "staffToken": {
      "name": "staffToken"
    },
    "recipients": {
      "name": "recipients",
      "required": true
    }
  },
  "setOrderAdminFlags": {
    "staffToken": {
      "name": "staffToken"
    },
    "orderId": {
      "name": "orderId",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "isTest": {
      "name": "isTest",
      "type": "checkbox"
    },
    "alsoInClover": {
      "name": "alsoInClover",
      "type": "checkbox"
    }
  },
  "getClosingConfig": {
    "staffToken": {
      "name": "staffToken"
    }
  },
  "saveClosingCompany": {
    "staffToken": {
      "name": "staffToken"
    },
    "companyId": {
      "name": "companyId",
      "type": "number",
      "step": "any"
    },
    "legalName": {
      "name": "legalName",
      "required": true
    },
    "neq": {
      "name": "neq"
    },
    "tpsNumber": {
      "name": "tpsNumber"
    },
    "tvqNumber": {
      "name": "tvqNumber"
    },
    "address": {
      "name": "address"
    },
    "branches": {
      "name": "branches"
    }
  },
  "deleteClosingCompany": {
    "staffToken": {
      "name": "staffToken"
    },
    "companyId": {
      "name": "companyId",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "getClosingPreview": {
    "staffToken": {
      "name": "staffToken"
    },
    "year": {
      "name": "year",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "month": {
      "name": "month",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "companyId": {
      "name": "companyId",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "branch": {
      "name": "branch",
      "required": true
    }
  },
  "downloadClosingPdf": {
    "staffToken": {
      "name": "staffToken"
    },
    "year": {
      "name": "year",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "month": {
      "name": "month",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "companyId": {
      "name": "companyId",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "branch": {
      "name": "branch",
      "required": true
    }
  },
  "downloadClosingExcel": {
    "staffToken": {
      "name": "staffToken"
    },
    "year": {
      "name": "year",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "month": {
      "name": "month",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "companyId": {
      "name": "companyId",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "branch": {
      "name": "branch",
      "required": true
    }
  },
  "generateClosing": {
    "staffToken": {
      "name": "staffToken"
    },
    "year": {
      "name": "year",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "month": {
      "name": "month",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "companyId": {
      "name": "companyId",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "branch": {
      "name": "branch"
    },
    "reason": {
      "name": "reason"
    }
  },
  "listClosings": {
    "staffToken": {
      "name": "staffToken"
    }
  },
  "downloadStoredClosingFile": {
    "staffToken": {
      "name": "staffToken"
    },
    "closingId": {
      "name": "closingId",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "kind": {
      "name": "kind",
      "required": true
    }
  },
  "approveClosing": {
    "staffToken": {
      "name": "staffToken"
    },
    "closingId": {
      "name": "closingId",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "attachUberInvoice": {
    "staffToken": {
      "name": "staffToken"
    },
    "reference": {
      "name": "reference",
      "required": true
    },
    "issuerName": {
      "name": "issuerName"
    },
    "companyId": {
      "name": "companyId",
      "type": "number",
      "step": "any"
    },
    "periodStart": {
      "name": "periodStart"
    },
    "periodEnd": {
      "name": "periodEnd"
    },
    "totalCents": {
      "name": "totalCents",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "taxCents": {
      "name": "taxCents",
      "type": "number",
      "step": "any"
    },
    "fileBase64": {
      "name": "fileBase64"
    },
    "fileName": {
      "name": "fileName"
    },
    "charges": {
      "name": "charges"
    }
  },
  "importUberCsv": {
    "staffToken": {
      "name": "staffToken"
    },
    "csvText": {
      "name": "csvText",
      "required": true
    },
    "reference": {
      "name": "reference"
    },
    "issuerName": {
      "name": "issuerName"
    },
    "companyId": {
      "name": "companyId",
      "type": "number",
      "step": "any"
    }
  },
  "listUberInvoices": {
    "staffToken": {
      "name": "staffToken"
    }
  },
  "linkUberCharge": {
    "staffToken": {
      "name": "staffToken"
    },
    "chargeId": {
      "name": "chargeId",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "orderId": {
      "name": "orderId",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "addDeliveryExpense": {
    "staffToken": {
      "name": "staffToken"
    },
    "branch": {
      "name": "branch",
      "required": true
    },
    "periodStart": {
      "name": "periodStart",
      "required": true
    },
    "periodEnd": {
      "name": "periodEnd",
      "required": true
    },
    "amountCents": {
      "name": "amountCents",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "orderId": {
      "name": "orderId",
      "type": "number",
      "step": "any"
    },
    "note": {
      "name": "note"
    },
    "proofBase64": {
      "name": "proofBase64"
    },
    "proofName": {
      "name": "proofName"
    }
  },
  "listDeliveryExpenses": {
    "staffToken": {
      "name": "staffToken"
    }
  },
  "deleteDeliveryExpense": {
    "staffToken": {
      "name": "staffToken"
    },
    "expenseId": {
      "name": "expenseId",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "listClosingPayouts": {
    "staffToken": {
      "name": "staffToken"
    },
    "year": {
      "name": "year",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "month": {
      "name": "month",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "confirmPayoutDeposit": {
    "staffToken": {
      "name": "staffToken"
    },
    "stripePayoutId": {
      "name": "stripePayoutId",
      "required": true
    }
  },
  "listClosingReceipts": {
    "staffToken": {
      "name": "staffToken"
    },
    "year": {
      "name": "year",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "month": {
      "name": "month",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "companyId": {
      "name": "companyId",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "branch": {
      "name": "branch",
      "required": true
    }
  },
  "downloadClosingReceipt": {
    "staffToken": {
      "name": "staffToken"
    },
    "kind": {
      "name": "kind",
      "required": true
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "submitOrderFeedback": {
    "key": {
      "name": "key",
      "required": true
    },
    "rating": {
      "name": "rating",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "issues": {
      "name": "issues"
    },
    "comment": {
      "name": "comment"
    }
  },
  "getOrderFeedback": {
    "key": {
      "name": "key",
      "required": true
    }
  },
  "listOrderFeedback": {
    "staffToken": {
      "name": "staffToken"
    },
    "limit": {
      "name": "limit",
      "type": "number",
      "step": "any"
    }
  },
  "setFeedbackHandled": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "handled": {
      "name": "handled",
      "required": true,
      "type": "checkbox"
    }
  },
  "submitOrderComplaint": {
    "key": {
      "name": "key",
      "required": true
    },
    "issue": {
      "name": "issue"
    },
    "wish": {
      "name": "wish"
    },
    "details": {
      "name": "details"
    }
  },
  "getOrderComplaint": {
    "key": {
      "name": "key",
      "required": true
    }
  },
  "listOrderComplaints": {
    "staffToken": {
      "name": "staffToken"
    },
    "limit": {
      "name": "limit",
      "type": "number",
      "step": "any"
    }
  },
  "setComplaintHandled": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "handled": {
      "name": "handled",
      "required": true,
      "type": "checkbox"
    }
  },
  "registerAccount": {
    "profileKey": {
      "name": "profileKey",
      "required": true
    },
    "name": {
      "name": "name",
      "required": true
    },
    "email": {
      "name": "email",
      "required": true
    },
    "phone": {
      "name": "phone",
      "required": true
    },
    "password": {
      "name": "password",
      "required": true
    },
    "acceptTerms": {
      "name": "acceptTerms",
      "required": true,
      "type": "checkbox"
    },
    "marketingConsent": {
      "name": "marketingConsent",
      "type": "checkbox"
    },
    "lang": {
      "name": "lang"
    },
    "referralCode": {
      "name": "referralCode"
    }
  },
  "verifyAccount": {
    "email": {
      "name": "email",
      "required": true
    },
    "code": {
      "name": "code",
      "required": true
    }
  },
  "resendVerificationCode": {
    "email": {
      "name": "email",
      "required": true
    },
    "lang": {
      "name": "lang"
    }
  },
  "loginAccount": {
    "email": {
      "name": "email",
      "required": true
    },
    "password": {
      "name": "password",
      "required": true
    },
    "lang": {
      "name": "lang"
    }
  },
  "getMyAccount": {
    "token": {
      "name": "token",
      "required": true
    }
  },
  "logoutAccount": {
    "token": {
      "name": "token",
      "required": true
    }
  },
  "updateAccountPreferences": {
    "token": {
      "name": "token",
      "required": true
    },
    "name": {
      "name": "name",
      "required": true
    },
    "phone": {
      "name": "phone",
      "required": true
    },
    "marketingConsent": {
      "name": "marketingConsent",
      "required": true,
      "type": "checkbox"
    }
  },
  "getMyPreferences": {
    "token": {
      "name": "token"
    },
    "profileKey": {
      "name": "profileKey",
      "required": true
    }
  },
  "updateMyPreferences": {
    "token": {
      "name": "token"
    },
    "profileKey": {
      "name": "profileKey",
      "required": true
    },
    "notifyOrdersSms": {
      "name": "notifyOrdersSms",
      "type": "checkbox"
    },
    "marketingConsent": {
      "name": "marketingConsent",
      "type": "checkbox"
    },
    "prefBranch": {
      "name": "prefBranch"
    },
    "prefFulfillment": {
      "name": "prefFulfillment"
    },
    "prefTipPercent": {
      "name": "prefTipPercent",
      "type": "number",
      "step": "any"
    }
  },
  "deleteMyAccount": {
    "token": {
      "name": "token",
      "required": true
    }
  },
  "setAccountPhoto": {
    "token": {
      "name": "token",
      "required": true
    },
    "image": {
      "dataBase64": {
        "name": "dataBase64",
        "required": true
      },
      "mimeType": {
        "name": "mimeType",
        "required": true
      }
    }
  },
  "changeAccountPassword": {
    "token": {
      "name": "token",
      "required": true
    },
    "currentPassword": {
      "name": "currentPassword",
      "required": true
    },
    "newPassword": {
      "name": "newPassword",
      "required": true
    }
  },
  "requestPasswordReset": {
    "email": {
      "name": "email",
      "required": true
    },
    "lang": {
      "name": "lang"
    }
  },
  "resetPasswordWithCode": {
    "email": {
      "name": "email",
      "required": true
    },
    "code": {
      "name": "code",
      "required": true
    },
    "newPassword": {
      "name": "newPassword",
      "required": true
    }
  },
  "requestEmailLoginCode": {
    "email": {
      "name": "email",
      "required": true
    },
    "lang": {
      "name": "lang"
    }
  },
  "verifyEmailLoginCode": {
    "email": {
      "name": "email",
      "required": true
    },
    "code": {
      "name": "code",
      "required": true
    },
    "profileKey": {
      "name": "profileKey",
      "required": true
    },
    "name": {
      "name": "name"
    },
    "phone": {
      "name": "phone"
    },
    "acceptTerms": {
      "name": "acceptTerms",
      "type": "checkbox"
    },
    "marketingConsent": {
      "name": "marketingConsent",
      "type": "checkbox"
    },
    "referralCode": {
      "name": "referralCode"
    }
  },
  "linkGuestOrder": {
    "token": {
      "name": "token",
      "required": true
    },
    "orderKey": {
      "name": "orderKey",
      "required": true
    }
  },
  "getAccountOrders": {
    "token": {
      "name": "token",
      "required": true
    }
  },
  "getStaffAccess": {},
  "staffLogin": {
    "username": {
      "name": "username",
      "required": true
    },
    "password": {
      "name": "password",
      "required": true
    }
  },
  "getStaffSession": {
    "token": {
      "name": "token",
      "required": true
    }
  },
  "staffLogout": {
    "token": {
      "name": "token",
      "required": true
    }
  },
  "listStaffUsers": {
    "staffToken": {
      "name": "staffToken"
    }
  },
  "createStaffUser": {
    "staffToken": {
      "name": "staffToken"
    },
    "username": {
      "name": "username",
      "required": true
    },
    "password": {
      "name": "password",
      "required": true
    },
    "role": {
      "name": "role",
      "required": true
    }
  },
  "setStaffUserActive": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "active": {
      "name": "active",
      "required": true,
      "type": "checkbox"
    }
  },
  "setStaffUserBranch": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "branch": {
      "name": "branch"
    }
  },
  "setStaffUserPassword": {
    "staffToken": {
      "name": "staffToken"
    },
    "id": {
      "name": "id",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "password": {
      "name": "password",
      "required": true
    }
  },
  "listRegisteredCustomers": {
    "staffToken": {
      "name": "staffToken"
    }
  },
  "getMyCredit": {
    "token": {
      "name": "token",
      "required": true
    }
  },
  "getCustomerCredit": {
    "staffToken": {
      "name": "staffToken"
    },
    "customerId": {
      "name": "customerId",
      "required": true,
      "type": "number",
      "step": "any"
    }
  },
  "adjustCustomerCredit": {
    "staffToken": {
      "name": "staffToken"
    },
    "customerId": {
      "name": "customerId",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "amount": {
      "name": "amount",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "reason": {
      "name": "reason",
      "required": true
    }
  },
  "startGiftCardPayment": {
    "token": {
      "name": "token"
    },
    "profileKey": {
      "name": "profileKey",
      "required": true
    },
    "amountCents": {
      "name": "amountCents",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "buyerName": {
      "name": "buyerName"
    },
    "recipientName": {
      "name": "recipientName",
      "required": true
    },
    "delivery": {
      "name": "delivery",
      "required": true
    },
    "recipientPhone": {
      "name": "recipientPhone"
    },
    "message": {
      "name": "message"
    },
    "lang": {
      "name": "lang"
    },
    "saveCard": {
      "name": "saveCard",
      "type": "checkbox"
    }
  },
  "createGiftCardCheckout": {
    "token": {
      "name": "token"
    },
    "profileKey": {
      "name": "profileKey",
      "required": true
    },
    "amountCents": {
      "name": "amountCents",
      "required": true,
      "type": "number",
      "step": "any"
    },
    "buyerName": {
      "name": "buyerName"
    },
    "recipientName": {
      "name": "recipientName",
      "required": true
    },
    "delivery": {
      "name": "delivery",
      "required": true
    },
    "recipientPhone": {
      "name": "recipientPhone"
    },
    "message": {
      "name": "message"
    },
    "lang": {
      "name": "lang"
    }
  },
  "confirmGiftCardPayment": {
    "code": {
      "name": "code",
      "required": true
    },
    "token": {
      "name": "token"
    },
    "profileKey": {
      "name": "profileKey",
      "required": true
    }
  },
  "getGiftCard": {
    "code": {
      "name": "code",
      "required": true
    }
  },
  "claimGiftCard": {
    "code": {
      "name": "code",
      "required": true
    },
    "token": {
      "name": "token",
      "required": true
    }
  },
  "listMyGiftCards": {
    "token": {
      "name": "token"
    },
    "profileKey": {
      "name": "profileKey",
      "required": true
    }
  },
  "resendGiftCardSms": {
    "code": {
      "name": "code",
      "required": true
    },
    "token": {
      "name": "token"
    },
    "profileKey": {
      "name": "profileKey",
      "required": true
    }
  },
  "listGiftCardsAdmin": {
    "staffToken": {
      "name": "staffToken"
    },
    "search": {
      "name": "search"
    }
  },
  "voidGiftCard": {
    "staffToken": {
      "name": "staffToken"
    },
    "code": {
      "name": "code",
      "required": true
    }
  },
  "getMyReferral": {
    "token": {
      "name": "token",
      "required": true
    }
  },
  "checkReferralCode": {
    "code": {
      "name": "code",
      "required": true
    }
  },
  "listReferralsAdmin": {
    "staffToken": {
      "name": "staffToken"
    }
  },
  "getBroadcastAudiencePreview": {
    "staffToken": {
      "name": "staffToken"
    },
    "segment": {
      "name": "segment"
    }
  },
  "sendBroadcastSms": {
    "staffToken": {
      "name": "staffToken"
    },
    "message": {
      "name": "message",
      "required": true
    },
    "lang": {
      "name": "lang"
    },
    "segment": {
      "name": "segment"
    },
    "couponCode": {
      "name": "couponCode"
    },
    "image": {
      "name": "image"
    }
  },
  "getPushPublicKey": {},
  "subscribePush": {
    "staffToken": {
      "name": "staffToken"
    },
    "role": {
      "name": "role",
      "required": true
    },
    "branch": {
      "name": "branch"
    },
    "driverId": {
      "name": "driverId",
      "type": "number",
      "step": "any"
    },
    "endpoint": {
      "name": "endpoint",
      "required": true
    },
    "p256dh": {
      "name": "p256dh",
      "required": true
    },
    "auth": {
      "name": "auth",
      "required": true
    },
    "userAgent": {
      "name": "userAgent"
    }
  },
  "unsubscribePush": {
    "staffToken": {
      "name": "staffToken"
    },
    "endpoint": {
      "name": "endpoint",
      "required": true
    }
  },
  "getPushDeviceStatus": {
    "staffToken": {
      "name": "staffToken"
    },
    "endpoint": {
      "name": "endpoint",
      "required": true
    }
  },
  "subscribeOwnerPush": {
    "staffToken": {
      "name": "staffToken"
    },
    "endpoint": {
      "name": "endpoint",
      "required": true
    },
    "p256dh": {
      "name": "p256dh",
      "required": true
    },
    "auth": {
      "name": "auth",
      "required": true
    },
    "userAgent": {
      "name": "userAgent"
    }
  },
  "unsubscribeOwnerPush": {
    "staffToken": {
      "name": "staffToken"
    },
    "endpoint": {
      "name": "endpoint",
      "required": true
    }
  }
} as const;
