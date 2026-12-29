package in.karanrajbhar.tableturn;

import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.pdf.PdfDocument;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintDocumentInfo;
import android.print.PrintManager;
import android.provider.MediaStore;
import io.flutter.embedding.android.FlutterActivity;
import io.flutter.embedding.engine.FlutterEngine;
import io.flutter.plugin.common.MethodChannel;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import android.util.Base64;
import java.util.List;
import java.util.Map;

public class MainActivity extends FlutterActivity {
  private static final String CHANNEL = "tableturn/platform";
  private static final int PICK_IMAGE_REQUEST = 4711;
  private MethodChannel.Result pendingPickResult;

  @Override
  public void configureFlutterEngine(FlutterEngine flutterEngine) {
    super.configureFlutterEngine(flutterEngine);
    new MethodChannel(flutterEngine.getDartExecutor().getBinaryMessenger(), CHANNEL)
        .setMethodCallHandler(
            (call, result) -> {
              try {
                SharedPreferences prefs =
                    getSharedPreferences("tableturn", Context.MODE_PRIVATE);
                switch (call.method) {
                  case "storageGet":
                    result.success(prefs.getString(call.argument("key"), null));
                    break;
                  case "storageSet":
                    prefs
                        .edit()
                        .putString(call.argument("key"), call.argument("value"))
                        .apply();
                    result.success(null);
                    break;
                  case "storageRemove":
                    prefs.edit().remove(call.argument("key")).apply();
                    result.success(null);
                    break;
                  case "sharePng":
                    sharePng(
                        call.argument("bytes"),
                        call.argument("fileName"),
                        call.argument("text"));
                    result.success(null);
                    break;
                  case "pickImage":
                    pickImage(result);
                    break;
                  case "printQrSheet":
                    printQrSheet(call.argument("restaurant"), call.argument("cards"));
                    result.success(null);
                    break;
                  default:
                    result.notImplemented();
                }
              } catch (Exception e) {
                result.error("PLATFORM", e.getMessage(), null);
              }
            });
  }

  // Gallery pick for menu photos: downscale to max 1600px (HD) and
  // JPEG-compress until inside the server data:image cap (~520KB decoded).
  private void pickImage(MethodChannel.Result result) {
    if (pendingPickResult != null) {
      result.error("PICK_BUSY", "Photo picker already open", null);
      return;
    }
    pendingPickResult = result;
    Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
    intent.setType("image/*");
    intent.addCategory(Intent.CATEGORY_OPENABLE);
    startActivityForResult(
        Intent.createChooser(intent, "Menu photo chuno"), PICK_IMAGE_REQUEST);
  }

  @Override
  protected void onActivityResult(int requestCode, int resultCode, Intent data) {
    super.onActivityResult(requestCode, resultCode, data);
    if (requestCode != PICK_IMAGE_REQUEST || pendingPickResult == null) return;
    MethodChannel.Result result = pendingPickResult;
    pendingPickResult = null;
    if (resultCode != RESULT_OK || data == null || data.getData() == null) {
      result.success(null);
      return;
    }
    try {
      Uri uri = data.getData();
      Bitmap bitmap;
      try (InputStream in = getContentResolver().openInputStream(uri)) {
        bitmap = BitmapFactory.decodeStream(in);
      }
      if (bitmap == null) throw new IOException("Photo read nahi hui");
      int maxSide = 1600;
      int w = bitmap.getWidth();
      int h = bitmap.getHeight();
      if (Math.max(w, h) > maxSide) {
        float scale = (float) maxSide / Math.max(w, h);
        bitmap = Bitmap.createScaledBitmap(
            bitmap, Math.round(w * scale), Math.round(h * scale), true);
      }
      byte[] bytes = null;
      for (int quality = 88; quality >= 55; quality -= 8) {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        bitmap.compress(Bitmap.CompressFormat.JPEG, quality, out);
        bytes = out.toByteArray();
        if (bytes.length <= 500_000) break;
      }
      if (bytes == null || bytes.length > 520_000) {
        // Last resort: smaller dimensions, still clear on a phone menu.
        bitmap = Bitmap.createScaledBitmap(
            bitmap, bitmap.getWidth() * 3 / 4, bitmap.getHeight() * 3 / 4, true);
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        bitmap.compress(Bitmap.CompressFormat.JPEG, 80, out);
        bytes = out.toByteArray();
      }
      result.success(
          "data:image/jpeg;base64," + Base64.encodeToString(bytes, Base64.NO_WRAP));
    } catch (Exception e) {
      result.error("PICK_FAILED", e.getMessage(), null);
    }
  }

  private Uri saveToGallery(byte[] bytes, String fileName, String mime) throws IOException {
    if (Build.VERSION.SDK_INT >= 29) {
      ContentValues values = new ContentValues();
      values.put(MediaStore.MediaColumns.DISPLAY_NAME, fileName);
      values.put(MediaStore.MediaColumns.MIME_TYPE, mime);
      values.put(
          MediaStore.MediaColumns.RELATIVE_PATH,
          mime.startsWith("image") ? "Pictures/TableTurn" : "Download/TableTurn");
      Uri collection =
          mime.startsWith("image")
              ? MediaStore.Images.Media.EXTERNAL_CONTENT_URI
              : MediaStore.Downloads.EXTERNAL_CONTENT_URI;
      Uri uri = getContentResolver().insert(collection, values);
      if (uri == null) throw new IOException("MediaStore insert failed");
      try (OutputStream out = getContentResolver().openOutputStream(uri)) {
        out.write(bytes);
      }
      return uri;
    }
    File dir = new File(getExternalFilesDir(null), "TableTurn");
    if (!dir.exists()) dir.mkdirs();
    File file = new File(dir, fileName);
    try (FileOutputStream out = new FileOutputStream(file)) {
      out.write(bytes);
    }
    return Uri.fromFile(file);
  }

  private void sharePng(byte[] bytes, String fileName, String text) throws IOException {
    Uri uri = saveToGallery(bytes, fileName, "image/png");
    Intent intent = new Intent(Intent.ACTION_SEND);
    intent.setType("image/png");
    intent.putExtra(Intent.EXTRA_STREAM, uri);
    intent.putExtra(Intent.EXTRA_TEXT, text);
    intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
    startActivity(Intent.createChooser(intent, "QR share karo"));
  }

  @SuppressWarnings("unchecked")
  private void printQrSheet(String restaurant, List<Map<String, Object>> cards) {
    PrintManager printManager = (PrintManager) getSystemService(Context.PRINT_SERVICE);
    printManager.print(
        "TableTurn QR codes",
        new PrintDocumentAdapter() {
          @Override
          public void onLayout(
              PrintAttributes oldAttributes,
              PrintAttributes newAttributes,
              CancellationSignal cancellationSignal,
              LayoutResultCallback callback,
              Bundle extras) {
            callback.onLayoutFinished(
                new PrintDocumentInfo.Builder("tableturn-qr-codes.pdf")
                    .setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT)
                    .build(),
                true);
          }

          @Override
          public void onWrite(
              PageRange[] pages,
              ParcelFileDescriptor destination,
              CancellationSignal cancellationSignal,
              WriteResultCallback callback) {
            try {
              PdfDocument doc = buildQrPdf(restaurant, cards);
              try (FileOutputStream out = new FileOutputStream(destination.getFileDescriptor())) {
                doc.writeTo(out);
              }
              doc.close();
              callback.onWriteFinished(new PageRange[] {PageRange.ALL_PAGES});
            } catch (Exception e) {
              callback.onWriteFailed(e.getMessage());
            }
          }
        },
        new PrintAttributes.Builder()
            .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
            .setColorMode(PrintAttributes.COLOR_MODE_COLOR)
            .build());
  }

  private PdfDocument buildQrPdf(String restaurant, List<Map<String, Object>> cards) {
    PdfDocument doc = new PdfDocument();
    int pageW = 595, pageH = 842; // A4 at 72dpi
    int cols = 2, cardW = 255, cardH = 330, gap = 24, margin = 36;
    int perPage = cols * 2;
    Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    Paint text = new Paint(Paint.ANTI_ALIAS_FLAG);
    text.setColor(Color.rgb(28, 25, 23));
    text.setTextAlign(Paint.Align.CENTER);

    for (int start = 0; start < cards.size(); start += perPage) {
      PdfDocument.Page page =
          doc.startPage(new PdfDocument.PageInfo.Builder(pageW, pageH, start / perPage + 1).create());
      Canvas canvas = page.getCanvas();
      canvas.drawColor(Color.WHITE);
      for (int i = 0; i < perPage && start + i < cards.size(); i++) {
        Map<String, Object> card = cards.get(start + i);
        int col = i % cols, row = i / cols;
        float x = margin + col * (cardW + gap);
        float y = margin + row * (cardH + gap);
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(2.5f);
        paint.setColor(Color.rgb(249, 115, 22));
        canvas.drawRoundRect(new RectF(x, y, x + cardW, y + cardH), 18, 18, paint);
        float cx = x + cardW / 2f;
        text.setTextSize(17);
        text.setFakeBoldText(true);
        canvas.drawText(restaurant, cx, y + 36, text);
        text.setTextSize(26);
        text.setColor(Color.rgb(234, 88, 12));
        canvas.drawText("Table " + card.get("label"), cx, y + 72, text);
        text.setColor(Color.rgb(28, 25, 23));
        byte[] png = (byte[]) card.get("png");
        Bitmap bmp = BitmapFactory.decodeByteArray(png, 0, png.length);
        float qrSize = 190;
        canvas.drawBitmap(
            bmp, null, new RectF(cx - qrSize / 2, y + 86, cx + qrSize / 2, y + 86 + qrSize), paint);
        text.setTextSize(16);
        canvas.drawText("Scan karke order karo", cx, y + 302, text);
        text.setTextSize(11);
        text.setFakeBoldText(false);
        canvas.drawText("Scan to view menu & order", cx, y + 320, text);
        text.setFakeBoldText(true);
      }
      doc.finishPage(page);
    }
    return doc;
  }
}
