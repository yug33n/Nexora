package app.nexora.mobile;

import android.app.Activity;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.ai.edge.litertlm.Backend;
import com.google.ai.edge.litertlm.Content;
import com.google.ai.edge.litertlm.Contents;
import com.google.ai.edge.litertlm.Conversation;
import com.google.ai.edge.litertlm.ConversationConfig;
import com.google.ai.edge.litertlm.Engine;
import com.google.ai.edge.litertlm.EngineConfig;
import com.google.ai.edge.litertlm.LogSeverity;
import com.google.ai.edge.litertlm.Message;
import com.google.ai.edge.litertlm.SamplerConfig;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.Collections;

@CapacitorPlugin(name = "OnDeviceAi")
public class OnDeviceAiPlugin extends Plugin {
    private static final String PREFS = "on_device_ai";
    private static final String KEY_MODEL = "model_path";
    private static final String KEY_MODEL_NAME = "model_name";
    private static final String MODEL_DIR = "models";
    private static final String MODEL_FILE = "model.litertlm";
    private static final int MAX_OUTPUT_TOKENS = 256;
    private static final int MAX_NOTE_CHARS = 4000;

    private static final String SYSTEM_PROMPT = String.join(" ",
        "You extract dated events from personal notes.",
        "Return ONLY a JSON array without markdown fences or commentary.",
        "Each element must have the fields:",
        "\"title\" (short Russian title),",
        "\"kind\" (one of: event, deadline, reminder, birthday),",
        "\"date\" (YYYY-MM-DD),",
        "\"time\" (HH:MM, optional),",
        "\"quote\" (the exact fragment of the note, optional).",
        "Resolve relative dates using the current date supplied by the user.",
        "Include only events that have an explicit or relative date.",
        "For birthdays use kind=birthday. For deadlines use kind=deadline.",
        "Do not invent facts. Return [] when there is no dated event.");

    private final Object engineLock = new Object();
    private Engine engine;
    private String enginePath;

    @Override
    public void load() {
        try {
            Engine.Companion.setNativeMinLogSeverity(LogSeverity.ERROR);
        } catch (Throwable ignored) {
            // The Android 32-bit ABI is not shipped by LiteRT-LM; the JS fallback will be used.
        }
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        call.resolve(status());
    }

    @PluginMethod
    public void pickModel(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        startActivityForResult(call, intent, "modelPicked");
    }

    @ActivityCallback
    private void modelPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent intent = result.getData();
        if (result.getResultCode() != Activity.RESULT_OK || intent == null || intent.getData() == null) {
            call.resolve(status());
            return;
        }
        Uri source = intent.getData();
        new Thread(() -> {
            try {
                File directory = new File(getContext().getFilesDir(), MODEL_DIR);
                if (!directory.isDirectory() && !directory.mkdirs()) {
                    throw new IOException("Cannot create model directory");
                }
                File target = new File(directory, MODEL_FILE);
                File temporary = new File(directory, MODEL_FILE + ".tmp");
                try (InputStream input = getContext().getContentResolver().openInputStream(source);
                     OutputStream output = new FileOutputStream(temporary)) {
                    if (input == null) throw new IOException("Cannot open model file");
                    byte[] buffer = new byte[1024 * 1024];
                    int count;
                    while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
                    output.flush();
                }
                synchronized (engineLock) {
                    closeEngineLocked();
                    if (target.exists() && !target.delete()) throw new IOException("Cannot replace model");
                    if (!temporary.renameTo(target)) throw new IOException("Cannot import model");
                }
                String name = displayName(source);
                preferences().edit()
                    .putString(KEY_MODEL, target.getAbsolutePath())
                    .putString(KEY_MODEL_NAME, name != null ? name : target.getName())
                    .apply();
                call.resolve(status());
            } catch (Exception error) {
                call.reject("Cannot import LiteRT-LM model", error);
            }
        }, "nexora-model-import").start();
    }

    @PluginMethod
    public void clearModel(PluginCall call) {
        new Thread(() -> {
            synchronized (engineLock) {
                closeEngineLocked();
                File file = storedModelFile();
                if (file != null && file.isFile() && !file.delete()) {
                    call.reject("Cannot delete model");
                    return;
                }
            }
            preferences().edit().remove(KEY_MODEL).remove(KEY_MODEL_NAME).apply();
            call.resolve(status());
        }, "nexora-model-clear").start();
    }

    @PluginMethod
    public void extractEvents(PluginCall call) {
        File model = storedModelFile();
        if (model == null || !model.isFile()) {
            JSObject result = new JSObject();
            result.put("error", "no-model");
            call.resolve(result);
            return;
        }

        String title = call.getString("title", "");
        String text = call.getString("text", "");
        String today = call.getString("today", "");
        if (text.length() > MAX_NOTE_CHARS) text = text.substring(0, MAX_NOTE_CHARS);

        String prompt = "Current date: " + today + "\n"
            + "Note title: " + title + "\n"
            + "Note text:\n" + text + "\n\n"
            + "JSON array:";
        String finalPrompt = prompt;
        new Thread(() -> {
            try {
                String raw = generate(model, finalPrompt);
                JSObject result = new JSObject();
                result.put("raw", raw);
                call.resolve(result);
            } catch (Exception error) {
                call.reject("LiteRT-LM extraction failed", error);
            }
        }, "nexora-litert-lm").start();
    }

    private String generate(File model, String prompt) throws Exception {
        Engine local;
        synchronized (engineLock) {
            local = ensureEngineLocked(model);
        }
        ConversationConfig config = new ConversationConfig(
            Contents.Companion.of(SYSTEM_PROMPT),
            Collections.emptyList(),
            Collections.emptyList(),
            new SamplerConfig(1, 1.0, 0.0, 0),
            true,
            null,
            Collections.emptyMap(),
            null,
            false,
            MAX_OUTPUT_TOKENS);
        try (Conversation conversation = local.createConversation(config)) {
            Message message = conversation.sendMessage(prompt);
            StringBuilder text = new StringBuilder();
            for (Content content : message.getContents().getContents()) {
                if (content instanceof Content.Text) text.append(((Content.Text) content).getText());
            }
            return text.toString();
        }
    }

    private Engine ensureEngineLocked(File model) throws Exception {
        String path = model.getAbsolutePath();
        if (engine != null && engine.isInitialized() && path.equals(enginePath)) return engine;
        closeEngineLocked();
        EngineConfig config = new EngineConfig(
            path,
            new Backend.CPU(4, null),
            null,
            null,
            2048,
            null,
            getContext().getCacheDir().getAbsolutePath(),
            null,
            null);
        Engine created = new Engine(config);
        created.initialize();
        engine = created;
        enginePath = path;
        return engine;
    }

    private void closeEngineLocked() {
        if (engine != null) {
            try {
                engine.close();
            } catch (Throwable ignored) {
                // Releasing a partially initialized engine must not break model replacement.
            }
            engine = null;
            enginePath = null;
        }
    }

    private JSObject status() {
        File file = storedModelFile();
        boolean ready = file != null && file.isFile();
        JSObject result = new JSObject();
        result.put("available", ready);
        result.put("state", ready ? "ready" : "no-model");
        if (ready) {
            String name = preferences().getString(KEY_MODEL_NAME, null);
            result.put("modelName", name != null ? name : file.getName());
            result.put("modelSize", file.length());
        }
        return result;
    }

    private File storedModelFile() {
        String path = preferences().getString(KEY_MODEL, null);
        return path == null ? null : new File(path);
    }

    private android.content.SharedPreferences preferences() {
        return getContext().getSharedPreferences(PREFS, Activity.MODE_PRIVATE);
    }

    private String displayName(Uri uri) {
        try (Cursor cursor = getContext().getContentResolver().query(
            uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int index = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (index >= 0) return cursor.getString(index);
            }
        } catch (Exception ignored) {
            // Fall back to the target file name.
        }
        return null;
    }

    @Override
    protected void handleOnDestroy() {
        synchronized (engineLock) {
            closeEngineLocked();
        }
        super.handleOnDestroy();
    }
}
