import React, { useState } from 'react';
import { View, StyleSheet, TouchableOpacity, TextInput, Switch, Modal, ScrollView, Image } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from './Text';
import { colors, theme } from '../styles/theme';

interface SchemaFormProps {
  schema: any;
  data: Record<string, any>;
  onChange: (key: string, value: any) => void;
}

export function SchemaForm({ schema, data, onChange }: SchemaFormProps) {
  if (!schema || !schema.properties) return null;

  const [activeDropdown, setActiveDropdown] = useState<string | null>(null);

  const properties = Object.entries(schema.properties || {});
  
  // Sort booleans to the bottom
  const sortedProperties = properties.sort(([, aSchema]: [string, any], [, bSchema]: [string, any]) => {
    if (aSchema.type === 'boolean' && bSchema.type !== 'boolean') return 1;
    if (aSchema.type !== 'boolean' && bSchema.type === 'boolean') return -1;
    return 0;
  });

  const renderField = (key: string, fieldSchema: any) => {
    const isRequired = Array.isArray(schema.required) && schema.required.includes(key);
    const value = data[key];

    // BOOLEAN
    if (fieldSchema.type === 'boolean') {
      return (
        <View key={key} style={styles.fieldContainer}>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            <Switch
              value={!!value}
              onValueChange={(val) => onChange(key, val)}
              trackColor={{ false: colors.border, true: colors.primary }}
            />
            <View style={{ marginLeft: theme.spacing.md, flex: 1 }}>
              <Text variant="paragraph" color="text">
                {fieldSchema.title || key} {isRequired ? '*' : ''}
              </Text>
              {fieldSchema.description && (
                <Text variant="small" color="textSecondary" style={{ marginTop: 2 }}>
                  {fieldSchema.description}
                </Text>
              )}
            </View>
          </View>
        </View>
      );
    }

    // ENUM / DROPDOWN
    if (fieldSchema.enum && Array.isArray(fieldSchema.enum)) {
      return (
        <View key={key} style={styles.fieldContainer}>
          <Text variant="subheading" color="text" style={styles.fieldLabel}>
            {fieldSchema.title || key} {isRequired ? '*' : ''}
          </Text>
          {fieldSchema.description && (
            <Text variant="small" color="textSecondary" style={styles.fieldDesc}>
              {fieldSchema.description}
            </Text>
          )}
          <TouchableOpacity 
            style={styles.dropdownButton} 
            onPress={() => setActiveDropdown(activeDropdown === key ? null : key)}
          >
            <Text variant="paragraph" color={value ? 'text' : 'textSecondary'}>
              {value ? String(value) : `Select ${fieldSchema.title || key}`}
            </Text>
            <Ionicons name={activeDropdown === key ? "chevron-up" : "chevron-down"} size={20} color={colors.textSecondary} />
          </TouchableOpacity>

          {activeDropdown === key && (
            <View style={styles.dropdownList}>
              {fieldSchema.enum.map((option: any) => (
                <TouchableOpacity 
                  key={String(option)} 
                  style={styles.dropdownOption}
                  onPress={() => {
                    onChange(key, option);
                    setActiveDropdown(null);
                  }}
                >
                  <Text variant="paragraph" color={value === option ? 'primary' : 'text'}>
                    {String(option)}
                  </Text>
                  {value === option && <Ionicons name="checkmark" size={18} color={colors.primary} />}
                </TouchableOpacity>
              ))}
            </View>
          )}
        </View>
      );
    }

    // LOCATION
    if (fieldSchema.meta?.requiresLocation) {
      return (
        <View key={key} style={styles.fieldContainer}>
          <Text variant="subheading" color="text" style={styles.fieldLabel}>
            {fieldSchema.title || key} {isRequired ? '*' : ''}
          </Text>
          {fieldSchema.description && (
            <Text variant="small" color="textSecondary" style={styles.fieldDesc}>
              {fieldSchema.description}
            </Text>
          )}
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={[styles.input, { flex: 1, backgroundColor: '#F8FAFC', justifyContent: 'center' }]}>
              <Text variant="paragraph" color={value !== undefined ? 'text' : 'textSecondary'}>
                {value !== undefined ? String(value) : 'Fetched automatically'}
              </Text>
            </View>
            <TouchableOpacity 
              style={{ backgroundColor: colors.primary, padding: 12, borderRadius: theme.borderRadius.md }}
              onPress={() => {
                // Mock GPS fetch
                onChange(key, key === 'latitude' ? 23.3441 : 85.3096);
              }}
            >
              <Ionicons name="location-outline" size={24} color={colors.white} />
            </TouchableOpacity>
          </View>
        </View>
      );
    }

    // CAMERA
    if (fieldSchema.meta?.requiresCamera) {
      return (
        <View key={key} style={styles.fieldContainer}>
          <Text variant="subheading" color="text" style={styles.fieldLabel}>
            {fieldSchema.title || key} {isRequired ? '*' : ''}
          </Text>
          {fieldSchema.description && (
            <Text variant="small" color="textSecondary" style={styles.fieldDesc}>
              {fieldSchema.description}
            </Text>
          )}
          {value ? (
            <View style={{ position: 'relative', width: '100%', height: 200, borderRadius: theme.borderRadius.md, overflow: 'hidden' }}>
              <Image source={{ uri: String(value) }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />
              <TouchableOpacity 
                style={{ position: 'absolute', top: 8, right: 8, backgroundColor: 'rgba(0,0,0,0.5)', padding: 8, borderRadius: 20 }}
                onPress={() => onChange(key, undefined)}
              >
                <Ionicons name="close" size={20} color={colors.white} />
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity 
              style={[styles.fileButton, { borderColor: colors.primary, borderStyle: 'dashed', borderWidth: 2, backgroundColor: '#F0FDF4', padding: 24, alignItems: 'center' }]} 
              onPress={() => {
                // Mock Camera
                onChange(key, 'https://images.unsplash.com/photo-1542601906990-b4d3fb778b09?w=500&q=80');
              }}
            >
              <Ionicons name="camera-outline" size={32} color={colors.primary} style={{ marginBottom: 8 }} />
              <Text variant="paragraph" color="primary" style={{ fontWeight: '600' }}>
                Open Camera
              </Text>
            </TouchableOpacity>
          )}
        </View>
      );
    }

    // FILE UPLOAD (Placeholder)
    if (fieldSchema.type === 'file' || fieldSchema.format === 'binary') {
      return (
        <View key={key} style={styles.fieldContainer}>
          <Text variant="subheading" color="text" style={styles.fieldLabel}>
            {fieldSchema.title || key} {isRequired ? '*' : ''}
          </Text>
          {fieldSchema.description && (
            <Text variant="small" color="textSecondary" style={styles.fieldDesc}>
              {fieldSchema.description}
            </Text>
          )}
          <TouchableOpacity 
            style={styles.fileButton} 
            onPress={() => alert('File upload is not configured in this environment yet.')}
          >
            <Ionicons name="cloud-upload-outline" size={24} color={colors.primary} style={{ marginRight: 8 }} />
            <Text variant="paragraph" color="primary">
              {value ? 'File Selected' : 'Tap to Upload File'}
            </Text>
          </TouchableOpacity>
        </View>
      );
    }

    // ARRAY / LIST
    if (fieldSchema.type === 'array') {
      return (
        <View key={key} style={styles.fieldContainer}>
          <Text variant="subheading" color="text" style={styles.fieldLabel}>
            {fieldSchema.title || key} {isRequired ? '*' : ''}
          </Text>
          {fieldSchema.description && (
            <Text variant="small" color="textSecondary" style={styles.fieldDesc}>
              {fieldSchema.description}
            </Text>
          )}
          <TextInput
            style={styles.input}
            placeholder="Comma separated values"
            placeholderTextColor={colors.textSecondary}
            value={Array.isArray(value) ? value.join(', ') : ''}
            onChangeText={(val) => {
              onChange(key, val.split(',').map(s => s.trim()).filter(Boolean));
            }}
          />
        </View>
      );
    }

    // TEXT / NUMBER
    return (
      <View key={key} style={styles.fieldContainer}>
        <Text variant="subheading" color="text" style={styles.fieldLabel}>
          {fieldSchema.title || key} {isRequired ? '*' : ''}
        </Text>
        {fieldSchema.description && (
          <Text variant="small" color="textSecondary" style={styles.fieldDesc}>
            {fieldSchema.description}
          </Text>
        )}
        <TextInput
          style={styles.input}
          placeholder={`Enter ${fieldSchema.title || key}`}
          placeholderTextColor={colors.textSecondary}
          value={value !== undefined ? String(value) : ''}
          onChangeText={(val) => {
            if (fieldSchema.type === 'number') {
              const num = Number(val);
              onChange(key, isNaN(num) ? val : num);
            } else {
              onChange(key, val);
            }
          }}
          keyboardType={fieldSchema.type === 'number' ? 'numeric' : 'default'}
        />
      </View>
    );
  };

  return (
    <View style={styles.container}>
      {sortedProperties.map(([key, fieldSchema]) => renderField(key, fieldSchema))}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
  },
  fieldContainer: {
    marginBottom: theme.spacing.lg,
  },
  fieldLabel: {
    marginBottom: 4,
  },
  fieldDesc: {
    marginBottom: 8,
  },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: theme.borderRadius.md,
    padding: theme.spacing.md,
    fontSize: 16,
    color: colors.text,
    backgroundColor: colors.white,
  },
  dropdownButton: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: theme.borderRadius.md,
    padding: theme.spacing.md,
    backgroundColor: colors.white,
  },
  dropdownList: {
    marginTop: 4,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: theme.borderRadius.md,
    backgroundColor: colors.white,
    overflow: 'hidden',
  },
  dropdownOption: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: theme.spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  fileButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.primary,
    borderStyle: 'dashed',
    borderRadius: theme.borderRadius.md,
    padding: theme.spacing.lg,
    backgroundColor: 'rgba(37, 99, 235, 0.05)',
  }
});
