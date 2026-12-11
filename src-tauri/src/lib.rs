mod claude_code;
mod omnibox;
mod web_search;
mod web_tools;
mod workspace_tools;
mod file_viewer;
mod terminals;
mod projects;
mod codex_auth;
mod codex_usage;
mod codex_chat;
mod codex_models;
mod acp_agent;
mod asset_library;
mod openai_device;
mod openai_oauth;
mod typesafe;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            claude_code::detect_claude_code,
            claude_code::import_claude_code_oauth,
            openai_oauth::listen_openai_oauth_callback,
            codex_usage::fetch_codex_usage,
            codex_chat::codex_chat_stream,
            codex_chat::codex_chat_cancel,
            codex_models::fetch_codex_models,
            acp_agent::cursor_connection,
            acp_agent::cursor_login,
            acp_agent::opencode_connection,
            acp_agent::agent_acp_run,
            acp_agent::agent_acp_permission,
            acp_agent::agent_acp_stop,
            codex_usage::detect_codex_cli_auth,
            codex_auth::import_codex_cli_auth,
            openai_device::openai_device_auth_begin,
            openai_device::openai_device_auth_finish,
            workspace_tools::workspace_read_file,
            workspace_tools::workspace_write_file,
            file_viewer::workspace_apply_file_change,
            file_viewer::workspace_preview_file,
            file_viewer::workspace_preview_git_diff,
            file_viewer::workspace_reveal_file,
            file_viewer::pick_file_preview,
            file_viewer::read_edit_diff,
            workspace_tools::workspace_delete_file,
            workspace_tools::workspace_list_directory,
            workspace_tools::workspace_search_files,
            workspace_tools::workspace_grep,
            workspace_tools::workspace_rename_file,
            workspace_tools::workspace_move_file,
            workspace_tools::workspace_run_command,
            workspace_tools::workspace_glob_files,
            workspace_tools::workspace_diff_file,
            workspace_tools::workspace_git_status,
            workspace_tools::workspace_git_diff,
            workspace_tools::workspace_git_commit,
            typesafe::typesafe_system_one,
            web_tools::web_fetch,
            asset_library::asset_library_search,
            web_tools::web_search,
            web_tools::web_search_hits,
            workspace_tools::workspace_root_path,
            workspace_tools::set_workspace_root,
            workspace_tools::stage_workspace_attachment,
            workspace_tools::stage_workspace_attachment_bytes,
            workspace_tools::workspace_attachment_image_data_url,
            workspace_tools::workspace_attachment_pdf_text,
            projects::default_project_path,
            projects::default_workspace_path,
            projects::ensure_default_workspace,
            projects::ensure_chat_workspace_directory,
            projects::ensure_project_directory,
            terminals::terminal_spawn,
            terminals::terminal_list,
            terminals::terminal_write,
            terminals::terminal_resize,
            terminals::terminal_kill,
            terminals::terminal_read_tail,
            terminals::terminal_exec,
            projects::open_workspace_folder,
            projects::normalize_path_key,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
