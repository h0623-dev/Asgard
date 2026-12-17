package com.steey.dice;

import android.app.Activity;
import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.ConsumeParams;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.PurchasesUpdatedListener;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import org.json.JSONException;

/**
 * 다이아 충전(Google Play 결제 라이브러리). 웹 코드: src/platform/billing.ts, 서버 확인: server/play-billing.ts
 *
 * 랩 트랙 규정으로 결제는 Google Play 결제만 쓴다(docs/01). 카드 번호 같은 결제 정보는 Google 만 다루고 앱·서버는 받지 않는다.
 * - products: 상품(다이아 묶음)의 이름과 Google Play 가 정한 가격(이 기기의 통화·형식)
 * - buy: 결제 창을 띄운다. accountId(우리 공개 번호)를 결제에 묶어 두면 서버가 그 계정에만 다이아를 넣는다
 * - pending: 아직 끝내지 않은(consume 하지 않은) 결제. 앱은 접속할 때마다 서버로 다시 보낸다(결제 뒤 앱이 꺼진 경우)
 * - consume: 서버가 다이아를 넣었다고 답한 결제를 끝낸다(같은 상품을 다시 살 수 있게 된다)
 * 결제 창 밖에서 끝난 결제(나중에 끝난 대기 결제 등)는 'purchase' 알림으로 보낸다.
 */
@CapacitorPlugin(name = "PlayBilling")
public class PlayBillingPlugin extends Plugin {

    private BillingClient client;
    private final List<Runnable> waiting = new ArrayList<>();
    private boolean connecting = false;
    /** 결제 창을 띄운 buy 요청(한 번에 하나) */
    private PluginCall buying;

    private final PurchasesUpdatedListener onPurchases = (result, purchases) -> {
        JSObject r = new JSObject();
        int code = result.getResponseCode();
        r.put("state", code == BillingClient.BillingResponseCode.OK ? "done"
            : code == BillingClient.BillingResponseCode.USER_CANCELED ? "cancelled"
            : code == BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED ? "owned" : "error");
        r.put("code", code);
        r.put("purchases", list(purchases));
        PluginCall call = buying;
        buying = null;
        if (call != null) call.resolve(r);
        else if (purchases != null && !purchases.isEmpty()) notifyListeners("purchase", r);
    };

    @Override
    public void load() {
        client = BillingClient.newBuilder(getContext())
            .setListener(onPurchases)
            .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
            .enableAutoServiceReconnection()
            .build();
    }

    @Override
    protected void handleOnDestroy() {
        if (client != null) client.endConnection();
    }

    /** 결제 서비스에 붙은 뒤 할 일. 붙지 못하면 fail 로 알린다 */
    private void ready(PluginCall call, Runnable then) {
        if (client.isReady()) { then.run(); return; }
        synchronized (waiting) {
            waiting.add(() -> {
                if (client.isReady()) then.run();
                else call.reject("Google Play 결제에 연결하지 못했어요", "unavailable");
            });
            if (connecting) return;
            connecting = true;
        }
        client.startConnection(new BillingClientStateListener() {
            @Override
            public void onBillingSetupFinished(BillingResult result) { flush(); }

            @Override
            public void onBillingServiceDisconnected() { flush(); }
        });
    }

    private void flush() {
        List<Runnable> run;
        synchronized (waiting) {
            connecting = false;
            run = new ArrayList<>(waiting);
            waiting.clear();
        }
        for (Runnable r : run) r.run();
    }

    private static JSArray list(List<Purchase> purchases) {
        JSArray a = new JSArray();
        if (purchases == null) return a;
        for (Purchase p : purchases) {
            JSObject o = new JSObject();
            o.put("data", p.getOriginalJson());
            o.put("signature", p.getSignature());
            o.put("token", p.getPurchaseToken());
            o.put("pending", p.getPurchaseState() == Purchase.PurchaseState.PENDING);
            JSArray ids = new JSArray();
            for (String id : p.getProducts()) ids.put(id);
            o.put("products", ids);
            a.put(o);
        }
        return a;
    }

    private static List<String> ids(PluginCall call) {
        List<String> out = new ArrayList<>();
        JSArray a = call.getArray("ids");
        if (a == null) return out;
        try {
            for (Object o : a.toList()) if (o instanceof String) out.add((String) o);
        } catch (JSONException e) {
            // 잘못된 목록
        }
        return out;
    }

    private void details(List<String> ids, DetailsDone done) {
        List<QueryProductDetailsParams.Product> products = new ArrayList<>();
        for (String id : ids) {
            products.add(QueryProductDetailsParams.Product.newBuilder().setProductId(id).setProductType(BillingClient.ProductType.INAPP).build());
        }
        QueryProductDetailsParams params = QueryProductDetailsParams.newBuilder().setProductList(products).build();
        client.queryProductDetailsAsync(params, (result, res) -> {
            List<ProductDetails> got = res == null ? Collections.emptyList() : res.getProductDetailsList();
            done.run(result, got == null ? Collections.emptyList() : got);
        });
    }

    private interface DetailsDone { void run(BillingResult result, List<ProductDetails> list); }

    /** 상품의 한 번 사기 값. 예전 방식(하나뿐인 값)은 결제 라이브러리 8 에서 낡은 것이 되었지만 목록이 없는 상품에 남겨 둔다 */
    @SuppressWarnings("deprecation")
    private static ProductDetails.OneTimePurchaseOfferDetails offer(ProductDetails d) {
        List<ProductDetails.OneTimePurchaseOfferDetails> offers = d.getOneTimePurchaseOfferDetailsList();
        if (offers != null && !offers.isEmpty()) return offers.get(0);
        return d.getOneTimePurchaseOfferDetails();
    }

    @PluginMethod
    public void status(PluginCall call) {
        ready(call, () -> {
            JSObject r = new JSObject();
            r.put("ready", true);
            call.resolve(r);
        });
    }

    @PluginMethod
    public void products(PluginCall call) {
        List<String> want = ids(call);
        if (want.isEmpty()) { call.reject("상품이 없어요", "bad_request"); return; }
        ready(call, () -> details(want, (result, got) -> {
            JSArray a = new JSArray();
            for (ProductDetails d : got) {
                ProductDetails.OneTimePurchaseOfferDetails o = offer(d);
                if (o == null) continue;
                JSObject x = new JSObject();
                x.put("id", d.getProductId());
                x.put("name", d.getName());
                x.put("price", o.getFormattedPrice());
                x.put("micros", o.getPriceAmountMicros());
                x.put("currency", o.getPriceCurrencyCode());
                a.put(x);
            }
            JSObject r = new JSObject();
            r.put("products", a);
            r.put("code", result.getResponseCode());
            call.resolve(r);
        }));
    }

    @PluginMethod
    public void buy(PluginCall call) {
        String id = call.getString("id", "");
        String account = call.getString("accountId", "");
        if (id == null || id.isEmpty() || account == null || account.isEmpty() || account.length() > 64) {
            call.reject("잘못된 결제 요청이에요", "bad_request");
            return;
        }
        if (buying != null) { call.reject("이미 결제 창이 열려 있어요", "busy"); return; }
        ready(call, () -> details(Collections.singletonList(id), (result, got) -> {
            ProductDetails d = got.isEmpty() ? null : got.get(0);
            ProductDetails.OneTimePurchaseOfferDetails o = d == null ? null : offer(d);
            if (d == null || o == null) { call.reject("상품을 찾지 못했어요", "no_product"); return; }
            BillingFlowParams.ProductDetailsParams.Builder item = BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(d);
            if (o.getOfferToken() != null && !o.getOfferToken().isEmpty()) item.setOfferToken(o.getOfferToken());
            BillingFlowParams params = BillingFlowParams.newBuilder()
                .setProductDetailsParamsList(Collections.singletonList(item.build()))
                .setObfuscatedAccountId(account)
                .build();
            Activity activity = getActivity();
            activity.runOnUiThread(() -> {
                if (buying != null) { call.reject("이미 결제 창이 열려 있어요", "busy"); return; }
                buying = call;
                BillingResult launched = client.launchBillingFlow(activity, params);
                if (launched.getResponseCode() != BillingClient.BillingResponseCode.OK) {
                    buying = null;
                    JSObject r = new JSObject();
                    int code = launched.getResponseCode();
                    r.put("state", code == BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED ? "owned" : "error");
                    r.put("code", code);
                    r.put("purchases", new JSArray());
                    call.resolve(r);
                }
            });
        }));
    }

    @PluginMethod
    public void pending(PluginCall call) {
        ready(call, () -> client.queryPurchasesAsync(
            QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.INAPP).build(),
            (result, purchases) -> {
                JSObject r = new JSObject();
                r.put("purchases", list(purchases));
                r.put("code", result.getResponseCode());
                call.resolve(r);
            }));
    }

    @PluginMethod
    public void consume(PluginCall call) {
        String token = call.getString("token", "");
        if (token == null || token.isEmpty()) { call.reject("잘못된 요청이에요", "bad_request"); return; }
        ready(call, () -> client.consumeAsync(ConsumeParams.newBuilder().setPurchaseToken(token).build(), (result, t) -> {
            JSObject r = new JSObject();
            r.put("ok", result.getResponseCode() == BillingClient.BillingResponseCode.OK);
            r.put("code", result.getResponseCode());
            call.resolve(r);
        }));
    }
}
